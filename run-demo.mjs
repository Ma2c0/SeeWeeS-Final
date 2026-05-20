// ─── CLI Demo ───
// Run from terminal: node run-demo.mjs [scenario]
// Scenarios: normal, demandSurge, warehouseClosure, driverShortage, severeWeather, compound

import { runCycle, runWhatIf } from "./system.mjs";

const scenario = process.argv[2] || "compound";
const SEP = "─".repeat(70);

console.log(`\n${SEP}`);
console.log(`  SeeWeeS Multi-Agent Medical Logistics System`);
console.log(`  Scenario: ${scenario}`);
console.log(`${SEP}\n`);

// ── Single run with step logging ──
const state = await runCycle({
  scenario,
  onStep({ node, iteration, duration }) {
    const icon = {
      DataAgent: "📊",
      PlannerAgent: "🗺️",
      AuditAgent: "🔍",
      ReportAgent: "📋",
    }[node] || "⚙️";
    console.log(`  ${icon}  Step ${iteration}: ${node} (${duration}ms)`);
  },
});

console.log(`\n${SEP}`);
console.log(`  EXECUTION SUMMARY`);
console.log(`${SEP}`);
console.log(`  Cycle:      ${state.cycleId}`);
console.log(`  Status:     ${state.report.status}`);
console.log(`  Flow:       ${state.flow.history.length} steps`);
console.log(`  Corrections: ${state.audit.correctionCount}`);
console.log();

// ── KPIs ──
console.log(`  KPI DASHBOARD`);
console.log(`  ${"-".repeat(55)}`);
for (const [key, kpi] of Object.entries(state.report.kpis)) {
  const bar = kpi.status.toUpperCase().padEnd(10);
  console.log(`  ${kpi.label.padEnd(25)} ${String(kpi.value).padStart(6)}${kpi.unit}  [${bar}]`);
}
console.log();

// ── Top risks ──
if (state.report.topRisks.length > 0) {
  console.log(`  TOP RISKS`);
  console.log(`  ${"-".repeat(55)}`);
  for (const risk of state.report.topRisks) {
    console.log(`  [${risk.severity.padEnd(6)}] ${risk.risk}`);
  }
  console.log();
}

// ── Recommendations ──
if (state.report.recommendations.length > 0) {
  console.log(`  RECOMMENDATIONS`);
  console.log(`  ${"-".repeat(55)}`);
  for (let i = 0; i < state.report.recommendations.length; i++) {
    const rec = state.report.recommendations[i];
    console.log(`  ${i + 1}. [${rec.priority.toUpperCase()}] ${rec.action}`);
  }
  console.log();
}

// ── Audit trail ──
console.log(`  AUDIT TRAIL`);
console.log(`  ${"-".repeat(55)}`);
for (const entry of state.flow.history) {
  const time = entry.timestamp.split("T")[1].split(".")[0];
  console.log(`  ${time}  ${entry.agent.padEnd(15)} ${entry.event}`);
}

console.log(`\n${SEP}`);
console.log(`  Plan: ${state.plan.routes.length} routes | ${state.plan.contingencies.length} contingencies`);
console.log(`  Data: ${state.data.deliveries.length} deliveries | ${state.data.anomalies.length} anomalies`);
console.log(`${SEP}\n`);

// ── What-If comparison ──
console.log(`\n${"═".repeat(70)}`);
console.log(`  WHAT-IF SCENARIO COMPARISON`);
console.log(`${"═".repeat(70)}\n`);

const whatIf = await runWhatIf({
  "Baseline (Normal)": "normal",
  "Demand Surge (+40%)": "demandSurge",
  "Warehouse D Closure": "warehouseClosure",
  "Driver Shortage (-30%)": "driverShortage",
  "Severe Weather": "severeWeather",
});

// Table header
const col = (s, w) => String(s).padEnd(w);
console.log(`  ${col("Scenario", 25)} ${col("Risk", 6)} ${col("Delay%", 8)} ${col("SvcLvl%", 8)} ${col("Loops", 6)} ${col("Status", 18)}`);
console.log(`  ${"-".repeat(65)}`);

for (const r of whatIf) {
  console.log(
    `  ${col(r.scenario, 25)} ` +
    `${col(r.riskScore, 6)} ` +
    `${col(r.kpis.delayRisk.value, 8)} ` +
    `${col(r.kpis.serviceLevel.value, 8)} ` +
    `${col(r.correctionLoops, 6)} ` +
    `${col(r.status, 18)}`
  );
}

console.log(`\n${"═".repeat(70)}\n`);
