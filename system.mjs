// ─── SeeWeeS System ───
// Assembles the full multi-agent graph and exposes a single run() entry point.

import { AgentGraph } from "./core/graph.mjs";
import { createState, logEvent } from "./core/state.mjs";
import { dataAgent } from "./agents/data-agent.mjs";
import { plannerAgent } from "./agents/planner-agent.mjs";
import { auditAgent, auditDecision } from "./agents/audit-agent.mjs";
import { reportAgent } from "./agents/report-agent.mjs";
import {
  generateDeliveries,
  generateInventory,
  generateDrivers,
  generateWeather,
  generateScenario,
} from "./simulator/data-generator.mjs";

// Build the agent graph
export function buildGraph() {
  const graph = new AgentGraph("SeeWeeS Medical Logistics");

  graph
    .addNode("DataAgent", dataAgent)
    .addNode("PlannerAgent", plannerAgent)
    .addNode("AuditAgent", auditAgent)
    .addNode("ReportAgent", reportAgent)
    .setEntryPoint("DataAgent")
    .addEdge("DataAgent", "PlannerAgent")
    .addEdge("PlannerAgent", "AuditAgent")
    .addConditionalEdge("AuditAgent", auditDecision)
    // ReportAgent → __end__ (implicit, no edge defined)

  return graph;
}

// Run a full planning cycle
export async function runCycle(options = {}) {
  const {
    scenario = "normal",
    deliveryCount = 25,
    driverCount = 20,
    onStep,
  } = options;

  // 1. Create fresh state
  const state = createState();
  state.cycleId = `CYC-${Date.now().toString(36).toUpperCase()}`;
  state.timestamp = new Date().toISOString();

  // 2. Generate simulated data based on scenario
  const scenarioConfig = typeof scenario === "string"
    ? generateScenario(scenario)
    : scenario;

  state.data.deliveries = generateDeliveries(deliveryCount, scenarioConfig);
  state.data.inventory = generateInventory(scenarioConfig);
  state.data.drivers = generateDrivers(driverCount, scenarioConfig);
  state.data.weather = generateWeather(scenarioConfig);

  logEvent(state, "System", `Cycle started: scenario=${typeof scenario === "string" ? scenario : "custom"}`);

  // 3. Build and run graph
  const graph = buildGraph();
  const finalState = await graph.run(state, { onStep });

  logEvent(finalState, "System", `Cycle completed: status=${finalState.flow.status}`);

  return finalState;
}

// Run what-if comparison: run multiple scenarios and compare
export async function runWhatIf(scenarios, options = {}) {
  const results = [];

  for (const [name, config] of Object.entries(scenarios)) {
    const state = await runCycle({
      ...options,
      scenario: config,
    });

    results.push({
      scenario: name,
      kpis: state.report.kpis,
      riskScore: state.audit.riskScore,
      status: state.report.status,
      topRisks: state.report.topRisks,
      recommendations: state.report.recommendations,
      correctionLoops: state.audit.correctionCount,
    });
  }

  return results;
}
