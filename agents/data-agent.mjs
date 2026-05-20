// ─── DataAgent ───
// Responsibilities: ingest, validate, detect anomalies, fill gaps, update state.

import { logEvent } from "../core/state.mjs";
import { calculateDataQuality } from "../core/data-validator.mjs";

// Thresholds
const ANOMALY_DELAY_THRESHOLD = 60;    // minutes
const CAPACITY_WARNING = 90;           // percent

export async function dataAgent(state) {
  logEvent(state, "DataAgent", "started");

  const { deliveries, inventory, drivers, weather } = state.data;
  const anomalies = [];
  const missingFields = [];
  const augmented = [];

  // ── 1. Validate & fill missing weight data (cap to first 10000 for performance) ──
  const sampleSize = Math.min(deliveries.length, 10000);
  for (let i = 0; i < deliveries.length; i++) {
    const d = deliveries[i];
    if (d.weight === null || d.weight === undefined) {
      if (i < 100) { // Only track first 100 missing fields to avoid memory bloat
        missingFields.push({ record: d.id, field: "weight", type: "delivery" });
      }
      d.weight = estimateWeight(d.medicine, d.quantity);
      d._augmented = true;
      if (i < 100) {
        augmented.push({ id: d.id, field: "weight", method: "historical_average" });
      }
    }
  }

  // Calculate quality score properly (percentage-based, not linear penalty)
  const qualityScore = calculateDataQuality(deliveries);

  // ── 2. Anomaly detection ──
  // Delivery delays
  for (const d of deliveries) {
    if (d.estimatedDelay > ANOMALY_DELAY_THRESHOLD) {
      anomalies.push({
        type: "delivery_delay",
        severity: d.priority === "critical" ? "critical" : "warning",
        record: d.id,
        detail: `${d.medicine} to ${d.destination}: ${d.estimatedDelay}min delay (priority: ${d.priority})`,
        region: d.region,
      });
    }
  }

  // Warehouse capacity
  for (const wh of inventory) {
    if (!wh.operational) {
      anomalies.push({
        type: "warehouse_offline",
        severity: "critical",
        record: wh.warehouse,
        detail: `${wh.warehouse} is non-operational`,
        region: wh.region,
      });
    } else if (wh.capacityUsed >= CAPACITY_WARNING) {
      anomalies.push({
        type: "capacity_warning",
        severity: wh.capacityUsed >= 95 ? "critical" : "warning",
        record: wh.warehouse,
        detail: `${wh.warehouse} at ${wh.capacityUsed}% capacity`,
        region: wh.region,
      });
    }
  }

  // Driver availability per region
  const regionDrivers = {};
  for (const d of drivers) {
    if (!regionDrivers[d.region]) regionDrivers[d.region] = { total: 0, available: 0 };
    regionDrivers[d.region].total++;
    if (d.status === "available") regionDrivers[d.region].available++;
  }

  for (const [region, counts] of Object.entries(regionDrivers)) {
    const availRate = counts.available / counts.total;
    if (availRate < 0.3) {
      anomalies.push({
        type: "driver_shortage",
        severity: "critical",
        record: region,
        detail: `${region}: only ${counts.available}/${counts.total} drivers available (${Math.round(availRate * 100)}%)`,
        region,
      });
    }
  }

  // Weather risks
  for (const w of weather) {
    if (w.riskLevel === "high") {
      anomalies.push({
        type: "weather_disruption",
        severity: "critical",
        record: w.region,
        detail: `${w.region}: ${w.condition}, wind ${w.windSpeed}km/h, visibility ${w.visibility}`,
        region: w.region,
      });
    }
  }

  // ── 3. Write to state ──
  state.data.anomalies = anomalies;
  state.data.missingFields = missingFields;
  state.data.augmented = augmented;
  state.data.dataQuality = qualityScore;

  logEvent(state, "DataAgent", `completed: ${anomalies.length} anomalies, quality=${qualityScore}%`);
  return state;
}

function estimateWeight(medicine, quantity) {
  const avgWeightPerUnit = {
    "Insulin": 0.05,
    "Vaccines": 0.03,
    "Antibiotics": 0.08,
    "Blood Products": 0.25,
    "Chemotherapy Drugs": 0.15,
  };
  return Math.round((avgWeightPerUnit[medicine] || 0.1) * quantity * 100) / 100;
}
