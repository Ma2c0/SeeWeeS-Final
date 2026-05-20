// ─── System Runner for Uploaded Data ───
// Validates data first, then runs the graph pipeline.

import { buildGraph } from "./system.mjs";
import { createState, logEvent } from "./core/state.mjs";
import { processUploadedData } from "./core/data-parser.mjs";
import { validateUploadedData } from "./core/data-validator.mjs";
import {
  generateInventory,
  generateDrivers,
  generateWeather,
} from "./simulator/data-generator.mjs";

export async function runCycleWithData(files) {
  // 1. Parse uploaded files
  const { data: parsed, summary, unrecognized } = processUploadedData(files);

  // 2. Validate
  const validation = validateUploadedData(parsed, files);

  // 3. Create state
  const state = createState();
  state.cycleId = `CYC-UP-${Date.now().toString(36).toUpperCase()}`;
  state.timestamp = new Date().toISOString();

  // If validation has critical issues, return early with report
  if (!validation.valid) {
    logEvent(state, "System", `Upload rejected: ${validation.summary}`);
    state.flow.status = "rejected";
    state.report = {
      kpis: {},
      topRisks: [],
      recommendations: [],
      auditTrail: state.flow.history,
      summary: `DATA VALIDATION FAILED\n\n${validation.issues.map(i => `• [${i.severity.toUpperCase()}] ${i.message}`).join("\n")}\n\n` +
        (validation.warnings.length > 0
          ? `Warnings:\n${validation.warnings.map(w => `• ${w.message}`).join("\n")}\n\n`
          : "") +
        (unrecognized.length > 0
          ? `Unrecognized files (skipped):\n${unrecognized.map(u => `• ${u.filename} (${u.rowCount} rows, columns: ${u.columns.slice(0, 5).join(", ")}${u.columns.length > 5 ? "..." : ""})`).join("\n")}\n\n`
          : "") +
        `Please upload data with medical logistics fields (region, destination, medicine, priority, etc.).\nDownload templates from the dashboard for reference.`,
      status: "REJECTED",
      generatedAt: new Date().toISOString(),
      uploadSummary: {
        ...summary,
        simulated: [],
        filesReceived: files.map(f => f.filename),
        unrecognized: unrecognized.map(u => u.filename),
        validation,
      },
    };
    return state;
  }

  // 4. Fill in data — use parsed data, simulate anything missing
  state.data.deliveries = parsed.deliveries;

  state.data.inventory = parsed.inventory.length > 0
    ? parsed.inventory
    : generateInventory({});

  state.data.drivers = parsed.drivers.length > 0
    ? parsed.drivers
    : generateDrivers(Math.max(24, Math.ceil(parsed.deliveries.length / 10)), {});

  state.data.weather = parsed.weather.length > 0
    ? parsed.weather
    : generateWeather({});

  const simulated = [];
  if (parsed.inventory.length === 0) simulated.push("inventory (simulated)");
  if (parsed.drivers.length === 0) simulated.push("drivers (simulated)");
  if (parsed.weather.length === 0) simulated.push("weather (simulated)");

  logEvent(state, "System",
    `Upload cycle started: ${summary.deliveries} deliveries, ${summary.inventory} warehouses, ` +
    `${summary.drivers} drivers, ${summary.weather} weather records` +
    (simulated.length > 0 ? `. Auto-filled: ${simulated.join(", ")}` : "") +
    (unrecognized.length > 0 ? `. Skipped: ${unrecognized.map(u => u.filename).join(", ")}` : "") +
    (validation.warnings.length > 0 ? `. Warnings: ${validation.warnings.length}` : "")
  );

  // 5. Run the graph
  const graph = buildGraph();
  const finalState = await graph.run(state);

  logEvent(finalState, "System", `Upload cycle completed: status=${finalState.flow.status}`);

  // Attach upload summary to report
  finalState.report.uploadSummary = {
    ...summary,
    simulated,
    filesReceived: files.map(f => f.filename),
    unrecognized: unrecognized.map(u => u.filename),
    validation,
  };

  return finalState;
}
