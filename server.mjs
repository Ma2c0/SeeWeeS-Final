// ─── Web Server + API ───

import express from "express";
import multer from "multer";
import { fileURLToPath } from "url";
import path from "path";
import { runCycle, runWhatIf, buildGraph } from "./system.mjs";
import { runCycleWithData } from "./system-upload.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = 3200;

app.use(express.json());
app.use(express.static(path.join(__dirname, "dashboard")));

// Multer: accept up to 4 files (deliveries, inventory, drivers, weather)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// API: run with simulated data
app.post("/api/run", async (req, res) => {
  try {
    const { scenario = "normal", deliveryCount = 25, driverCount = 24 } = req.body;
    const state = await runCycle({ scenario, deliveryCount, driverCount });
    res.json({ ok: true, state });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// API: run with uploaded files
app.post("/api/upload", upload.array("files", 10), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ ok: false, error: "No files uploaded" });
    }

    const files = req.files.map(f => ({
      filename: f.originalname,
      buffer: f.buffer,
    }));

    const state = await runCycleWithData(files);
    res.json({ ok: true, state });
  } catch (err) {
    console.error("Upload error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// API: what-if comparison
app.post("/api/whatif", async (req, res) => {
  try {
    const results = await runWhatIf({
      "Baseline": "normal",
      "Demand Surge (+40%)": "demandSurge",
      "Warehouse Closure": "warehouseClosure",
      "Driver Shortage (−30%)": "driverShortage",
      "Severe Weather": "severeWeather",
      "Compound Crisis": "compound",
    });
    res.json({ ok: true, results });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// API: graph description
app.get("/api/graph", (req, res) => {
  const graph = buildGraph();
  res.json(graph.describe());
});

// API: download sample template
app.get("/api/template/:type", (req, res) => {
  const templates = {
    deliveries: [
      { id:"DLV-0001", region:"Region A", origin:"Warehouse A", destination:"Hospital A1", medicine:"Insulin", priority:"critical", quantity:200, scheduledTime:"08:30", estimatedDelay:12, requiresColdChain:true, weight:10.5 },
      { id:"DLV-0002", region:"Region B", origin:"Warehouse B", destination:"Hospital B3", medicine:"Vaccines", priority:"high", quantity:150, scheduledTime:"09:00", estimatedDelay:5, requiresColdChain:true, weight:4.5 },
      { id:"DLV-0003", region:"Region A", origin:"Warehouse A", destination:"Hospital A2", medicine:"Antibiotics", priority:"standard", quantity:500, scheduledTime:"10:30", estimatedDelay:0, requiresColdChain:false, weight:40 },
    ],
    inventory: [
      { warehouse:"Warehouse A", region:"Region A", capacityUsed:78, totalCapacity:100, operational:true, coldStorageAvailable:true },
      { warehouse:"Warehouse B", region:"Region B", capacityUsed:92, totalCapacity:100, operational:true, coldStorageAvailable:true },
      { warehouse:"Warehouse C", region:"Region C", capacityUsed:65, totalCapacity:100, operational:true, coldStorageAvailable:false },
    ],
    drivers: [
      { id:"DRV-001", name:"Zhang Wei", region:"Region A", status:"available", hoursWorked:2, maxHours:12, vehicleCapacity:500, hasColdChainVehicle:true },
      { id:"DRV-002", name:"Li Na", region:"Region B", status:"available", hoursWorked:0, maxHours:12, vehicleCapacity:800, hasColdChainVehicle:false },
      { id:"DRV-003", name:"Wang Fang", region:"Region A", status:"on_route", hoursWorked:6, maxHours:12, vehicleCapacity:600, hasColdChainVehicle:true },
    ],
    weather: [
      { region:"Region A", condition:"clear", temperature:22, windSpeed:15, visibility:"normal", riskLevel:"low", roadCondition:"normal" },
      { region:"Region B", condition:"heavy_rain", temperature:18, windSpeed:45, visibility:"low", riskLevel:"high", roadCondition:"hazardous" },
      { region:"Region C", condition:"rain", temperature:20, windSpeed:25, visibility:"normal", riskLevel:"medium", roadCondition:"normal" },
    ],
  };

  const data = templates[req.params.type];
  if (!data) return res.status(404).json({ error: "Unknown template type" });

  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", `attachment; filename=${req.params.type}_template.json`);
  res.json(data);
});

app.listen(PORT, () => {
  console.log(`\n  SeeWeeS Dashboard → http://localhost:${PORT}\n`);
});
