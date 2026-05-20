# SeeWeeS

A multi-agent system for medical delivery logistics. It takes supply chain data (deliveries, inventory, drivers, weather) and runs it through a sequence of specialized agents that analyze conditions, plan routes, audit for safety violations, and produce a final report with KPIs and risk assessments.

The whole thing is built around a directed graph execution engine -- agents pass state forward, and if the audit step finds problems, it loops back to the planner for correction (up to 3 times before escalating).

## What it does

The system processes medical logistics data through four agents:

- **DataAgent** -- Ingests raw data, detects anomalies, fills gaps, assigns a data quality score.
- **PlannerAgent** -- Builds delivery routes, matches cold-chain medicines to cold-chain vehicles, allocates drivers across regions, and splits overloaded zones automatically.
- **AuditAgent** -- Checks the plan against safety constraints. If something fails, it sends the plan back to the Planner for revision. After 3 failed loops it escalates. High-risk plans get flagged for human approval.
- **ReportAgent** -- Calculates KPIs (delivery rates, delay times, utilization, risk scores), surfaces top risks, and generates recommendations.

```
Upload / Simulate
       |
  Data Parsing + Validation
       |
  DataAgent --> PlannerAgent --> AuditAgent
                                    |
                              Decision Gate
                              |     |     |
                           pass  retry  escalate
                              |     |     |
                        ReportAgent  |  ESCALATED
                                     |
                              PlannerAgent (retry)
```

## Graph engine

The execution engine follows a LangGraph-style pattern: nodes are async functions that receive and return shared state, edges are either direct or conditional, and there is a hard iteration cap (50) to prevent runaway loops.

Conditional edges let the audit step decide at runtime whether to approve, retry, or escalate -- so the control flow adapts to what the data actually looks like.

## Running it

```bash
npm install
npm start
```

This starts the web dashboard at `http://localhost:3200`.

For CLI testing:

```bash
node run-demo.mjs normal
node run-demo.mjs demandSurge
node run-demo.mjs warehouseClosure
node run-demo.mjs driverShortage
node run-demo.mjs severeWeather
node run-demo.mjs compound
```

Each scenario generates synthetic data reflecting a specific disruption, runs the full agent pipeline, and prints the results.

## Web dashboard

The dashboard has two modes:

**Simulate** -- Pick a scenario from the dropdown, hit run, and watch each agent process the data in sequence. Results include KPI cards, risk breakdowns, route distribution charts, a detailed route table, and a full audit trail showing every decision the system made.

**Upload** -- Drag in your own CSV, Excel, or JSON files. The parser auto-detects file types by filename and column headers (supports both English and Chinese headers). Missing data types get backfilled with simulated defaults so you can test with partial data.

There is also a what-if comparison mode that runs all six scenarios side by side and shows the results in a bar chart.

## API

| Method | Path | What it does |
|--------|------|-------------|
| `POST` | `/api/run` | Run a named scenario with simulated data |
| `POST` | `/api/upload` | Upload files and run analysis on real data |
| `POST` | `/api/whatif` | Run all scenarios and compare results |
| `GET` | `/api/graph` | Returns the graph structure as JSON |
| `GET` | `/api/template/:type` | Download sample data templates |

## File structure

```
core/
  state.mjs           -- shared state definition
  graph.mjs           -- directed graph execution engine
  data-parser.mjs     -- file parsing and column mapping
  data-validator.mjs  -- schema validation

agents/
  data-agent.mjs      -- anomaly detection, gap filling
  planner-agent.mjs   -- route planning, resource allocation
  audit-agent.mjs     -- safety checks, correction loops
  report-agent.mjs    -- KPIs, risk assessment, recommendations

simulator/
  data-generator.mjs  -- synthetic data for 6 scenarios

dashboard/
  index.html          -- web UI

server.mjs            -- Express API
system.mjs            -- graph assembly and simulation runner
system-upload.mjs     -- upload processing pipeline
run-demo.mjs          -- CLI entry point
```

## Data format

The system expects up to four data types. Only deliveries are required; the rest are optional.

**Deliveries** -- `id, region, destination, medicine, priority, quantity, scheduledTime, estimatedDelay, requiresColdChain, weight`

**Inventory** -- `warehouse, region, capacityUsed, totalCapacity, operational`

**Drivers** -- `id, name, region, status, hoursWorked, maxHours, vehicleCapacity, hasColdChainVehicle`

**Weather** -- `region, condition, temperature, windSpeed, visibility, riskLevel`

Column headers can be in English or Chinese. The parser maps common Chinese equivalents automatically.

## How it handles edge cases

- Non-medical data gets rejected at the validation layer with a clear explanation of what went wrong.
- If a region has more than 200 deliveries, the planner splits it into sub-zones.
- Cold-chain medicines are automatically matched to drivers with cold-chain vehicles. If there are not enough, the system flags it.
- When drivers are short in one region but available in another, the planner borrows across regions.
- KPIs show "NO DATA" instead of zeros or misleading defaults when information is missing.
- The audit loop caps at 3 retries. If the planner cannot fix the violations by then, the plan is escalated rather than approved with known problems.

## Tech

Node.js, Express, vanilla JavaScript. No frameworks on the frontend -- the dashboard is a single HTML file with Chart.js for visualizations. The agent graph runs entirely server-side.
