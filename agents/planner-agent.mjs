// ─── PlannerAgent ───
// Responsibilities: route optimization, resource allocation, contingency planning.

import { logEvent } from "../core/state.mjs";

export async function plannerAgent(state) {
  const revision = state.plan.revision;
  logEvent(state, "PlannerAgent", `started (revision ${revision})`);

  const { deliveries, inventory, drivers, weather, anomalies } = state.data;
  const prevViolations = state.audit.violations;

  // ── 1. Group deliveries by region ──
  let regionGroups = {};
  for (const d of deliveries) {
    if (!regionGroups[d.region]) regionGroups[d.region] = [];
    regionGroups[d.region].push(d);
  }

  // Auto-split oversized regions (>200 deliveries per region)
  const MAX_PER_REGION = 200;
  const splitGroups = {};
  for (const [region, items] of Object.entries(regionGroups)) {
    if (items.length <= MAX_PER_REGION) {
      splitGroups[region] = items;
    } else {
      // Split into sub-regions
      const numSplits = Math.ceil(items.length / MAX_PER_REGION);
      for (let s = 0; s < numSplits; s++) {
        const subRegion = region === "Unknown" ? `Zone-${String.fromCharCode(65 + (s % 26))}` : `${region}-${s + 1}`;
        splitGroups[subRegion] = items.slice(s * MAX_PER_REGION, (s + 1) * MAX_PER_REGION);
      }
    }
  }
  regionGroups = splitGroups;

  const routes = [];
  const allocations = [];
  let routeIdx = 0;
  const globalUsedDrivers = new Set();

  for (const [region, regionDeliveries] of Object.entries(regionGroups)) {
    // Sort by priority then time
    const sorted = regionDeliveries.sort((a, b) => {
      const prio = { critical: 0, high: 1, standard: 2 };
      return (prio[a.priority] - prio[b.priority]) || a.scheduledTime.localeCompare(b.scheduledTime);
    });

    // Available drivers for this region
    // On revision, allow borrowing from other regions with surplus
    let regionDrivers = drivers.filter(d => d.region === region && d.status === "available" && !globalUsedDrivers.has(d.id));

    if (revision > 0 && regionDrivers.length < Math.ceil(sorted.length / 3)) {
      // Borrow idle drivers from other regions
      const borrowed = drivers.filter(d =>
        d.region !== region && d.status === "available" && !globalUsedDrivers.has(d.id)
      ).slice(0, 3);
      regionDrivers = [...regionDrivers, ...borrowed];
    }
    const weatherRisk = weather.find(w => w.region === region);
    const isWeatherHazard = weatherRisk?.riskLevel === "high";

    // Split into batches
    const batchSize = Math.max(3, Math.ceil(sorted.length / Math.max(regionDrivers.length, 1)));
    const batches = [];
    for (let i = 0; i < sorted.length; i += batchSize) {
      batches.push(sorted.slice(i, i + batchSize));
    }

    // ── Smart assignment: match cold-chain needs to cold-chain drivers ──
    const coldBatches = batches.filter(b => b.some(d => d.requiresColdChain));
    const normalBatches = batches.filter(b => !b.some(d => d.requiresColdChain));
    const coldDrivers = regionDrivers.filter(d => d.hasColdChainVehicle);
    const normalDrivers = regionDrivers.filter(d => !d.hasColdChainVehicle);

    // Assign cold-chain drivers to cold-chain batches first
    const assignedPairs = [];
    const usedDriverIds = new Set();

    for (let i = 0; i < coldBatches.length; i++) {
      const driver = coldDrivers[i] || null; // may run out of cold drivers
      if (driver) { usedDriverIds.add(driver.id); globalUsedDrivers.add(driver.id); }
      assignedPairs.push({ batch: coldBatches[i], driver, needsCold: true });
    }

    // Remaining drivers (cold drivers not used + all normal drivers)
    const remainingDrivers = [
      ...coldDrivers.filter(d => !usedDriverIds.has(d.id)),
      ...normalDrivers,
    ];

    for (let i = 0; i < normalBatches.length; i++) {
      const driver = remainingDrivers[i] || null;
      if (driver) globalUsedDrivers.add(driver.id);
      assignedPairs.push({ batch: normalBatches[i], driver, needsCold: false });
    }

    // Build route objects
    for (const { batch, driver, needsCold } of assignedPairs) {
      routeIdx++;
      const hasColdChain = batch.some(d => d.requiresColdChain);

      const route = {
        id: `RT-${String(routeIdx).padStart(3, "0")}`,
        region,
        deliveries: batch.map(d => d.id),
        driver: driver?.id || "UNASSIGNED",
        driverName: driver?.name || "Unassigned",
        estimatedTime: calculateRouteTime(batch, isWeatherHazard),
        deliveryCount: batch.length,
        hasColdChain,
        driverHasColdChain: driver?.hasColdChainVehicle || false,
        weatherRisk: isWeatherHazard ? "high" : "normal",
        adjusted: revision > 0,
        contingencyRoute: isWeatherHazard ? `RT-${String(routeIdx).padStart(3, "0")}-B` : null,
        totalWeight: batch.reduce((sum, d) => sum + (d.weight || 0), 0),
        maxPriority: batch[0]?.priority || "standard",
      };

      routes.push(route);
    }

    allocations.push({
      region,
      driversAssigned: regionDrivers.length,
      deliveriesAssigned: regionDeliveries.length,
      warehouse: inventory.find(w => w.region === region)?.warehouse || "Unknown",
      capacityUsed: inventory.find(w => w.region === region)?.capacityUsed || 0,
    });
  }

  // ── Contingencies ──
  const contingencies = routes
    .filter(r => r.weatherRisk === "high" || r.driver === "UNASSIGNED")
    .map(r => ({
      originalRoute: r.id,
      issue: r.driver === "UNASSIGNED" ? "no_driver" : "weather_risk",
      fallback: r.contingencyRoute || `${r.id}-FALLBACK`,
      action: r.driver === "UNASSIGNED"
        ? "Request driver from adjacent region or delay standard-priority deliveries"
        : `Activate alternate route ${r.contingencyRoute}, add 20min buffer`,
    }));

  // ── Write to state ──
  state.plan.routes = routes;
  state.plan.allocations = allocations;
  state.plan.contingencies = contingencies;
  if (revision > 0) {
    state.plan.revisionReasons.push(...prevViolations.map(v => v.detail));
  }

  const unassigned = routes.filter(r => r.driver === "UNASSIGNED").length;
  const coldMismatches = routes.filter(r => r.hasColdChain && !r.driverHasColdChain && r.driver !== "UNASSIGNED").length;
  logEvent(state, "PlannerAgent",
    `completed: ${routes.length} routes, ${contingencies.length} contingencies, ${unassigned} unassigned, ${coldMismatches} cold-chain mismatches`
  );

  return state;
}

function calculateRouteTime(deliveries, weatherHazard) {
  const base = deliveries.length * 18;
  const weatherPenalty = weatherHazard ? base * 0.35 : 0;
  const priorityBonus = deliveries.some(d => d.priority === "critical") ? -10 : 0;
  return Math.round(base + weatherPenalty + priorityBonus);
}
