// ─── Data Parser ───
// Parse uploaded files (CSV, Excel, JSON) into system-compatible data structures.
// Handles flexible column names, missing fields, and Chinese/English headers.

import { readFileSync } from "fs";
import XLSX from "xlsx";

// ── Column name mappings (flexible, case-insensitive) ──
const DELIVERY_MAP = {
  id:              ["id","delivery_id","deliveryid","order_id","orderid","编号","订单号","配送单号"],
  region:          ["region","area","zone","district","区域","地区","片区"],
  origin:          ["origin","warehouse","source","from","出发地","仓库","发货仓"],
  destination:     ["destination","dest","to","hospital","target","目的地","收货地","医院"],
  medicine:        ["medicine","drug","product","item","medication","药品","药物","产品","品名"],
  priority:        ["priority","level","urgency","优先级","紧急程度"],
  quantity:        ["quantity","qty","amount","count","数量"],
  scheduledTime:   ["scheduled_time","scheduledtime","time","delivery_time","schedule","计划时间","配送时间","预计时间"],
  estimatedDelay:  ["estimated_delay","estimateddelay","delay","delay_min","delay_minutes","延迟","预计延迟","延误分钟"],
  requiresColdChain:["requires_cold_chain","requirescoldchain","cold_chain","coldchain","cold","冷链","需要冷链","是否冷链"],
  weight:          ["weight","total_weight","kg","重量"],
  status:          ["status","state","状态"],
};

const INVENTORY_MAP = {
  warehouse:       ["warehouse","name","warehouse_name","仓库","仓库名"],
  region:          ["region","area","zone","区域","地区"],
  capacityUsed:    ["capacity_used","capacityused","used","usage","usage_pct","使用率","已用容量"],
  totalCapacity:   ["total_capacity","totalcapacity","capacity","total","总容量"],
  operational:     ["operational","active","status","open","运营中","是否运营"],
};

const DRIVER_MAP = {
  id:              ["id","driver_id","driverid","编号","司机编号"],
  name:            ["name","driver_name","drivername","姓名","司机"],
  region:          ["region","area","zone","区域"],
  status:          ["status","availability","state","状态"],
  hoursWorked:     ["hours_worked","hoursworked","hours","worked_hours","已工作时长","工时"],
  maxHours:        ["max_hours","maxhours","limit","最大工时","工时上限"],
  vehicleCapacity: ["vehicle_capacity","vehiclecapacity","capacity","载量","车辆容量"],
  hasColdChainVehicle:["has_cold_chain","hascoldchain","cold_chain_vehicle","coldchain","冷链车","是否冷链车"],
};

const WEATHER_MAP = {
  region:          ["region","area","zone","区域","地区"],
  condition:       ["condition","weather","type","天气","天气状况"],
  temperature:     ["temperature","temp","气温","温度"],
  windSpeed:       ["wind_speed","windspeed","wind","风速"],
  visibility:      ["visibility","vis","能见度"],
  riskLevel:       ["risk_level","risklevel","risk","风险","风险等级"],
  roadCondition:   ["road_condition","roadcondition","road","路况"],
};

// ── Parse file content ──

export function parseFile(buffer, filename) {
  const ext = filename.toLowerCase().split(".").pop();

  if (ext === "json") {
    return JSON.parse(buffer.toString("utf-8"));
  }

  // CSV or Excel
  const workbook = XLSX.read(buffer, { type: "buffer" });

  // If single sheet, return as array
  // If multiple sheets, return as { sheetName: data[] }
  const sheets = {};
  for (const name of workbook.SheetNames) {
    sheets[name] = XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: null });
  }

  if (workbook.SheetNames.length === 1) {
    return sheets[workbook.SheetNames[0]];
  }
  return sheets;
}

// ── Map raw rows to system schema ──

function findColumn(row, aliases) {
  const keys = Object.keys(row);
  for (const alias of aliases) {
    const match = keys.find(k => k.toLowerCase().replace(/[\s_-]/g, "") === alias.replace(/[\s_-]/g, ""));
    if (match) return match;
  }
  return null;
}

function mapRow(row, mapping, defaults = {}) {
  const result = { ...defaults };
  for (const [field, aliases] of Object.entries(mapping)) {
    const col = findColumn(row, aliases);
    if (col !== null && row[col] !== null && row[col] !== undefined && row[col] !== "") {
      result[field] = row[col];
    }
  }
  return result;
}

function toBool(val) {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val > 0;
  if (typeof val === "string") {
    const v = val.toLowerCase().trim();
    return ["true","yes","1","是","y","有"].includes(v);
  }
  return false;
}

function toNum(val, def = 0) {
  const n = Number(val);
  return isNaN(n) ? def : n;
}

// ── Detect data type from columns ──

function detectType(rows) {
  if (!rows.length) return "unknown";
  const cols = Object.keys(rows[0]).map(k => k.toLowerCase().replace(/[\s_-]/g, ""));

  // Strict detection: require domain-specific columns, not generic ones like "order_id"
  const deliveryHints = ["medicine","drug","hospital","coldchain","requirescoldchain","药品","药物","医院","冷链"];
  if (deliveryHints.some(h => cols.some(c => c.includes(h)))) return "deliveries";

  const inventoryHints = ["warehouse","capacity","stocklevel","仓库","容量","库存"];
  if (inventoryHints.some(h => cols.some(c => c.includes(h)))) return "inventory";

  const driverHints = ["driverid","drivername","maxhours","vehiclecapacity","coldchainvehicle","司机","车辆"];
  if (driverHints.some(h => cols.some(c => c.includes(h)))) return "drivers";

  const weatherHints = ["weather","temperature","windspeed","roadcondition","天气","温度","风速"];
  if (weatherHints.some(h => cols.some(c => c.includes(h)))) return "weather";

  // Not recognized — don't guess
  return "unknown";
}

// ── Main: process uploaded files into state.data ──

export function processUploadedData(files) {
  // files: [{ filename, buffer }] or a pre-parsed object
  const data = {
    deliveries: [],
    inventory: [],
    drivers: [],
    weather: [],
  };

  const parsed = [];

  for (const file of files) {
    const content = parseFile(file.buffer, file.filename);

    if (Array.isArray(content)) {
      // Single dataset
      parsed.push({ filename: file.filename, rows: content });
    } else if (typeof content === "object") {
      // Multi-sheet Excel or JSON object
      for (const [sheetName, rows] of Object.entries(content)) {
        if (Array.isArray(rows)) {
          parsed.push({ filename: `${file.filename}/${sheetName}`, rows });
        }
      }
    }
  }

  const unrecognized = [];

  for (const { filename, rows } of parsed) {
    if (!rows.length) continue;

    // Detect or infer type
    const fnLower = filename.toLowerCase();
    let type;
    if (fnLower.includes("deliver") || fnLower.includes("配送"))
      type = "deliveries";
    else if (fnLower.includes("inventor") || fnLower.includes("warehouse") || fnLower.includes("仓库") || fnLower.includes("库存"))
      type = "inventory";
    else if (fnLower.includes("driver") || fnLower.includes("司机") || fnLower.includes("车辆"))
      type = "drivers";
    else if (fnLower.includes("weather") || fnLower.includes("天气"))
      type = "weather";
    else
      type = detectType(rows);

    // If still unknown, record it and skip — don't force into deliveries
    if (type === "unknown") {
      unrecognized.push({ filename, columns: Object.keys(rows[0] || {}), rowCount: rows.length });
      continue;
    }

    switch (type) {
      case "deliveries":
        data.deliveries = rows.map((row, i) => {
          const d = mapRow(row, DELIVERY_MAP, {
            id: `DLV-${String(i + 1).padStart(4, "0")}`,
            region: "Unknown",
            origin: "Unknown",
            destination: "Unknown",
            medicine: "Unknown",
            priority: "standard",
            quantity: 1,
            scheduledTime: "08:00",
            estimatedDelay: 0,
            requiresColdChain: false,
            weight: null,
            status: "pending",
          });
          d.quantity = toNum(d.quantity, 1);
          d.estimatedDelay = toNum(d.estimatedDelay, 0);
          d.requiresColdChain = toBool(d.requiresColdChain);
          d.weight = d.weight !== null ? toNum(d.weight, null) : null;
          return d;
        });
        break;

      case "inventory":
        data.inventory = rows.map(row => {
          const inv = mapRow(row, INVENTORY_MAP, {
            warehouse: "Unknown",
            region: "Unknown",
            capacityUsed: 50,
            totalCapacity: 100,
            operational: true,
          });
          inv.capacityUsed = toNum(inv.capacityUsed, 50);
          inv.totalCapacity = toNum(inv.totalCapacity, 100);
          inv.operational = toBool(inv.operational);
          inv.stockLevels = inv.stockLevels || {};
          inv.coldStorageAvailable = inv.coldStorageAvailable !== undefined ? toBool(inv.coldStorageAvailable) : true;
          return inv;
        });
        break;

      case "drivers":
        data.drivers = rows.map((row, i) => {
          const drv = mapRow(row, DRIVER_MAP, {
            id: `DRV-${String(i + 1).padStart(3, "0")}`,
            name: `Driver ${i + 1}`,
            region: "Unknown",
            status: "available",
            hoursWorked: 0,
            maxHours: 12,
            vehicleCapacity: 500,
            hasColdChainVehicle: false,
          });
          drv.hoursWorked = toNum(drv.hoursWorked, 0);
          drv.maxHours = toNum(drv.maxHours, 12);
          drv.vehicleCapacity = toNum(drv.vehicleCapacity, 500);
          drv.hasColdChainVehicle = toBool(drv.hasColdChainVehicle);
          if (!["available","on_route","resting","unavailable"].includes(drv.status)) drv.status = "available";
          return drv;
        });
        break;

      case "weather":
        data.weather = rows.map(row => {
          const w = mapRow(row, WEATHER_MAP, {
            region: "Unknown",
            condition: "clear",
            temperature: 20,
            windSpeed: 10,
            visibility: "normal",
            riskLevel: "low",
            roadCondition: "normal",
          });
          w.temperature = toNum(w.temperature, 20);
          w.windSpeed = toNum(w.windSpeed, 10);
          return w;
        });
        break;

    }
  }

  return {
    data,
    summary: {
      deliveries: data.deliveries.length,
      inventory: data.inventory.length,
      drivers: data.drivers.length,
      weather: data.weather.length,
    },
    unrecognized,
  };
}
