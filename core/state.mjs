// ─── Central State ───
// Shared mutable state that all agents read from and write to.

export function createState() {
  return {
    // Metadata
    cycleId: null,
    timestamp: null,
    region: "ALL",

    // Data layer (written by DataAgent)
    data: {
      deliveries: [],
      inventory: [],
      drivers: [],
      weather: [],
      anomalies: [],
      dataQuality: 0,       // 0–100
      missingFields: [],
      augmented: [],         // fields that were simulated
    },

    // Plan layer (written by PlannerAgent)
    plan: {
      routes: [],
      allocations: [],
      contingencies: [],
      revision: 0,          // how many times re-planned
      revisionReasons: [],
    },

    // Audit layer (written by AuditAgent)
    audit: {
      passed: false,
      violations: [],
      riskScore: 0,          // 0–100
      requiresHumanApproval: false,
      correctionCount: 0,
    },

    // Report layer (written by ReportAgent)
    report: {
      kpis: {},
      topRisks: [],
      recommendations: [],
      auditTrail: [],
      summary: "",
    },

    // Flow control
    flow: {
      currentAgent: null,
      status: "idle",        // idle | running | completed | escalated
      history: [],           // ordered list of agent executions
      errors: [],
    },
  };
}

export function logEvent(state, agent, event) {
  state.flow.history.push({
    agent,
    event,
    timestamp: new Date().toISOString(),
  });
}
