// ─── Graph Engine ───
// LangGraph-style directed graph with conditional edges, loops, and state passing.

export class AgentGraph {
  constructor(name) {
    this.name = name;
    this.nodes = new Map();           // name → async fn(state) => state
    this.edges = new Map();           // name → { targets: [...], condition?: fn(state) => string }
    this.entryPoint = null;
    this.maxIterations = 50;          // safety cap
  }

  addNode(name, fn) {
    this.nodes.set(name, fn);
    return this;
  }

  // Simple edge: A → B
  addEdge(from, to) {
    this.edges.set(from, { type: "direct", target: to });
    return this;
  }

  // Conditional edge: A → fn(state) returns node name
  addConditionalEdge(from, conditionFn) {
    this.edges.set(from, { type: "conditional", condition: conditionFn });
    return this;
  }

  setEntryPoint(name) {
    this.entryPoint = name;
    return this;
  }

  async run(state, { onStep } = {}) {
    if (!this.entryPoint) throw new Error("No entry point set");

    let current = this.entryPoint;
    let iterations = 0;

    state.flow.status = "running";

    while (current && current !== "__end__" && iterations < this.maxIterations) {
      iterations++;
      const nodeFn = this.nodes.get(current);
      if (!nodeFn) throw new Error(`Node "${current}" not found in graph`);

      state.flow.currentAgent = current;

      // Execute the agent
      const startTime = Date.now();
      state = await nodeFn(state);
      const duration = Date.now() - startTime;

      // Callback for live monitoring
      if (onStep) {
        onStep({ node: current, iteration: iterations, duration, state });
      }

      // Determine next node
      const edge = this.edges.get(current);
      if (!edge) {
        current = "__end__";
      } else if (edge.type === "direct") {
        current = edge.target;
      } else if (edge.type === "conditional") {
        current = edge.condition(state);
      }
    }

    if (iterations >= this.maxIterations) {
      state.flow.status = "escalated";
      state.flow.errors.push(`Max iterations (${this.maxIterations}) reached`);
    } else if (state.flow.status === "running") {
      state.flow.status = "completed";
    }

    state.flow.currentAgent = null;
    return state;
  }

  // Return a serializable description of the graph structure
  describe() {
    const nodes = [...this.nodes.keys()];
    const edges = [];
    for (const [from, edge] of this.edges) {
      if (edge.type === "direct") {
        edges.push({ from, to: edge.target, type: "direct" });
      } else {
        edges.push({ from, type: "conditional", label: "condition" });
      }
    }
    return { name: this.name, entryPoint: this.entryPoint, nodes, edges };
  }
}
