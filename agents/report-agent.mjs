// ─── ReportAgent ───
// Responsibilities: KPI calculation, risk highlights, recommendations, audit trail.

import { logEvent } from "../core/state.mjs";

export async function reportAgent(state) {
  logEvent(state, "ReportAgent", "started");

  const { deliveries, anomalies, dataQuality } = state.data;
  const { routes, contingencies, revision } = state.plan;
  const { violations, riskScore, correctionCount, requiresHumanApproval, passed } = state.audit;

  // ── 1. Calculate KPIs ──
  const totalDeliveries = deliveries.length;

  // Detect if delay data is real or all defaults
  const hasRealDelayData = deliveries.some(d => d.estimatedDelay > 0);
  const hasRealPriorityData = deliveries.some(d => d.priority !== "standard");
  const hasRealRegionData = deliveries.some(d => d.region !== "Unknown");

  const delayedDeliveries = deliveries.filter(d => d.estimatedDelay > 30).length;
  const criticalDelayed = deliveries.filter(d => d.priority === "critical" && d.estimatedDelay > 15).length;

  const delayRisk = totalDeliveries > 0
    ? Math.round((delayedDeliveries / totalDeliveries) * 1000) / 10
    : 0;

  const assignedRoutes = routes.filter(r => r.driver !== "UNASSIGNED").length;
  const totalRoutes = routes.length;
  const utilization = totalRoutes > 0
    ? Math.round((assignedRoutes / totalRoutes) * 1000) / 10
    : 0;

  const onTimeDeliveries = deliveries.filter(d => d.estimatedDelay <= 30).length;
  const serviceLevel = totalDeliveries > 0
    ? Math.round((onTimeDeliveries / totalDeliveries) * 1000) / 10
    : 0;

  const kpis = {
    delayRisk: {
      value: delayRisk,
      unit: "%",
      status: !hasRealDelayData ? "no_data" : delayRisk < 5 ? "green" : delayRisk < 12 ? "amber" : "red",
      label: "Delivery Delay Risk",
      note: !hasRealDelayData ? "No delay data provided — all values are defaults" : undefined,
    },
    utilization: {
      value: utilization,
      unit: "%",
      status: utilization >= 70 && utilization <= 90 ? "optimal" : utilization < 70 ? "underused" : "strained",
      label: "Resource Utilization",
    },
    serviceLevel: {
      value: serviceLevel,
      unit: "%",
      status: !hasRealDelayData ? "no_data" : serviceLevel >= 95 ? "target" : serviceLevel >= 90 ? "watch" : "critical",
      label: "Service Level",
      note: !hasRealDelayData ? "Based on default delay values — not actual performance" : undefined,
    },
    correctionLoops: {
      value: correctionCount,
      unit: "",
      status: correctionCount <= 1 ? "normal" : correctionCount === 2 ? "warning" : "escalation",
      label: "Correction Loops",
    },
    dataQuality: {
      value: dataQuality,
      unit: "%",
      status: dataQuality >= 90 ? "good" : dataQuality >= 70 ? "fair" : "poor",
      label: "Data Quality",
    },
    riskScore: {
      value: riskScore,
      unit: "/100",
      status: riskScore < 30 ? "low" : riskScore < 65 ? "moderate" : "high",
      label: "Composite Risk",
    },
  };

  // ── 2. Top risks ──
  const topRisks = [];

  // From anomalies
  const criticalAnomalies = anomalies.filter(a => a.severity === "critical");
  for (const a of criticalAnomalies.slice(0, 3)) {
    topRisks.push({
      risk: a.detail,
      severity: "High",
      type: a.type,
      region: a.region,
    });
  }

  // From violations
  for (const v of violations.filter(v => v.severity === "critical").slice(0, 2)) {
    topRisks.push({
      risk: v.detail,
      severity: "High",
      type: v.type,
      region: v.region,
    });
  }

  // From contingencies
  if (contingencies.length > 0) {
    topRisks.push({
      risk: `${contingencies.length} routes require contingency plans`,
      severity: "Medium",
      type: "contingency_needed",
      region: "Multiple",
    });
  }

  // ── 3. Recommendations ──
  const recommendations = [];

  // Driver-related
  const driverShortageRegions = anomalies
    .filter(a => a.type === "driver_shortage")
    .map(a => a.region);
  if (driverShortageRegions.length > 0) {
    recommendations.push({
      priority: "immediate",
      action: `Reassign drivers to ${driverShortageRegions.join(", ")} from adjacent regions with surplus capacity`,
      rationale: "Critical deliveries in these regions may be delayed without driver reallocation",
    });
  }

  // Weather-related
  const weatherRegions = anomalies
    .filter(a => a.type === "weather_disruption")
    .map(a => a.region);
  if (weatherRegions.length > 0) {
    recommendations.push({
      priority: "immediate",
      action: `Activate contingency routes for ${weatherRegions.join(", ")}. Add 20-minute buffer to all delivery windows.`,
      rationale: "Severe weather conditions increase delay risk and road safety concerns",
    });
  }

  // Warehouse capacity
  const capacityWarnings = anomalies.filter(a => a.type === "capacity_warning" && a.severity === "critical");
  if (capacityWarnings.length > 0) {
    recommendations.push({
      priority: "short-term",
      action: `Initiate overflow protocol for ${capacityWarnings.map(c => c.record).join(", ")}. Redirect incoming shipments to backup warehouses.`,
      rationale: "Warehouses above 95% risk stockout and processing delays",
    });
  }

  // Data quality
  if (dataQuality < 80) {
    recommendations.push({
      priority: "short-term",
      action: "Investigate data pipeline for missing fields. Simulated data was used for this cycle.",
      rationale: `Data quality at ${dataQuality}% — decisions based on augmented data carry higher uncertainty`,
    });
  }

  // Service level
  if (serviceLevel < 90) {
    recommendations.push({
      priority: "strategic",
      action: "Schedule a review meeting to address declining service level trend",
      rationale: `Service level at ${serviceLevel}% is below the 90% minimum threshold`,
    });
  }

  // Human approval
  if (requiresHumanApproval) {
    recommendations.push({
      priority: "immediate",
      action: "HUMAN APPROVAL REQUIRED — Risk score exceeds threshold. Review plan before execution.",
      rationale: `Composite risk score is ${riskScore}/100, above the ${65} auto-approval limit`,
    });
  }

  // ── 4. Audit trail ──
  const auditTrail = state.flow.history.map(h => ({
    agent: h.agent,
    event: h.event,
    timestamp: h.timestamp,
  }));

  // ── 5. Summary ──
  const statusWord = state.flow.status === "escalated" ? "ESCALATED" :
    requiresHumanApproval ? "PENDING HUMAN APPROVAL" :
    passed ? "APPROVED" : "REVIEW NEEDED";

  const summary =
    `SeeWeeS Planning Cycle ${state.cycleId} — Status: ${statusWord}\n\n` +
    `Processed ${totalDeliveries} deliveries across ${routes.length} routes.\n` +
    `Delay risk: ${delayRisk}% | Service level: ${serviceLevel}% | Risk score: ${riskScore}/100\n` +
    `Correction loops: ${correctionCount} | Data quality: ${dataQuality}%\n\n` +
    `Top action: ${recommendations[0]?.action || "No immediate action required."}`;

  // ── Write to state ──
  state.report = {
    kpis,
    topRisks: topRisks.slice(0, 5),
    recommendations,
    auditTrail,
    summary,
    generatedAt: new Date().toISOString(),
    status: statusWord,
  };

  logEvent(state, "ReportAgent", `completed: ${topRisks.length} risks, ${recommendations.length} recommendations`);
  return state;
}
