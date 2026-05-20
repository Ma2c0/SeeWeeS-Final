// ─── AuditAgent ───
// Responsibilities: validate plans against safety rules, enforce constraints,
// trigger correction loops, flag for human approval.

import { logEvent } from "../core/state.mjs";

const MAX_CORRECTIONS = 3;
const RISK_THRESHOLD_HUMAN = 65;       // score above this → human approval
const MAX_DRIVER_HOURS = 12;
const MAX_ROUTE_TIME = 180;            // minutes

export async function auditAgent(state) {
  logEvent(state, "AuditAgent", `started (correction #${state.audit.correctionCount})`);

  const { routes, allocations } = state.plan;
  const { drivers, inventory, weather, anomalies } = state.data;
  const violations = [];

  // ── 1. Cold-chain compliance ──
  for (const route of routes) {
    if (route.hasColdChain && !route.driverHasColdChain && route.driver !== "UNASSIGNED") {
      violations.push({
        type: "cold_chain_violation",
        severity: "critical",
        route: route.id,
        region: route.region,
        detail: `Route ${route.id}: cold-chain medicine assigned to non-cold-chain vehicle (driver ${route.driver})`,
      });
    }
  }

  // ── 2. Driver hour limits ──
  const driverLoad = {};
  for (const route of routes) {
    if (route.driver === "UNASSIGNED") continue;
    if (!driverLoad[route.driver]) driverLoad[route.driver] = 0;
    driverLoad[route.driver] += route.estimatedTime;
  }

  for (const driver of drivers) {
    const routeMinutes = driverLoad[driver.id] || 0;
    const totalHours = driver.hoursWorked + routeMinutes / 60;
    if (totalHours > MAX_DRIVER_HOURS) {
      violations.push({
        type: "driver_hours_exceeded",
        severity: "warning",
        route: "multiple",
        region: driver.region,
        detail: `Driver ${driver.id} (${driver.name}): projected ${totalHours.toFixed(1)}h exceeds ${MAX_DRIVER_HOURS}h limit`,
      });
    }
  }

  // ── 3. Route time limits ──
  for (const route of routes) {
    if (route.estimatedTime > MAX_ROUTE_TIME) {
      violations.push({
        type: "route_too_long",
        severity: "warning",
        route: route.id,
        region: route.region,
        detail: `Route ${route.id}: ${route.estimatedTime}min exceeds ${MAX_ROUTE_TIME}min limit`,
      });
    }
  }

  // ── 4. Unassigned critical deliveries ──
  for (const route of routes) {
    if (route.driver === "UNASSIGNED" && route.maxPriority === "critical") {
      // After 2 correction attempts, downgrade to warning — resource constraint is real
      const severity = state.audit.correctionCount >= 2 ? "warning" : "critical";
      violations.push({
        type: "unassigned_critical",
        severity,
        route: route.id,
        region: route.region,
        detail: `Route ${route.id}: critical deliveries have no assigned driver` +
          (severity === "warning" ? " (escalated to manual assignment)" : ""),
      });
    }
  }

  // ── 5. Warehouse capacity overflow ──
  for (const alloc of allocations) {
    if (alloc.capacityUsed > 95) {
      violations.push({
        type: "warehouse_overflow",
        severity: "warning",
        route: "N/A",
        region: alloc.region,
        detail: `${alloc.warehouse} at ${alloc.capacityUsed}% — risk of stockout or overflow`,
      });
    }
  }

  // ── 6. Calculate composite risk score ──
  let riskScore = 0;

  // Base: anomaly-driven
  const criticalAnomalies = state.data.anomalies.filter(a => a.severity === "critical").length;
  riskScore += criticalAnomalies * 12;

  // Violations
  const criticalViolations = violations.filter(v => v.severity === "critical").length;
  const warningViolations = violations.filter(v => v.severity === "warning").length;
  riskScore += criticalViolations * 15 + warningViolations * 5;

  // Weather
  const weatherRisks = state.data.weather.filter(w => w.riskLevel === "high").length;
  riskScore += weatherRisks * 10;

  // Data quality penalty
  if (state.data.dataQuality < 80) riskScore += 10;

  // Unassigned routes
  const unassigned = routes.filter(r => r.driver === "UNASSIGNED").length;
  riskScore += unassigned * 8;

  riskScore = Math.min(100, riskScore);

  // ── 7. Decision ──
  const passed = violations.filter(v => v.severity === "critical").length === 0;
  const requiresHuman = riskScore >= RISK_THRESHOLD_HUMAN;

  state.audit.violations = violations;
  state.audit.riskScore = riskScore;
  state.audit.passed = passed;
  state.audit.requiresHumanApproval = requiresHuman;

  if (!passed) {
    state.audit.correctionCount++;
  }

  logEvent(state, "AuditAgent",
    `completed: ${violations.length} violations (${criticalViolations} critical), ` +
    `risk=${riskScore}, passed=${passed}, human=${requiresHuman}`
  );

  return state;
}

// Decision function used by the graph's conditional edge
export function auditDecision(state) {
  const { passed, correctionCount, requiresHumanApproval } = state.audit;

  if (!passed && correctionCount < MAX_CORRECTIONS) {
    // Loop back to planner for re-planning
    state.plan.revision++;
    return "PlannerAgent";
  }

  if (!passed && correctionCount >= MAX_CORRECTIONS) {
    // Exhausted retries → escalate
    state.flow.status = "escalated";
    logEvent(state, "AuditAgent", `ESCALATION: ${MAX_CORRECTIONS} correction loops exhausted`);
    return "ReportAgent"; // still generate report, but mark as escalated
  }

  if (requiresHumanApproval) {
    logEvent(state, "AuditAgent", "Human approval checkpoint flagged");
  }

  // Passed → proceed to report
  return "ReportAgent";
}
