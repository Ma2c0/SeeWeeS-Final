// ─── Realistic Data Simulator ───
// Generates synthetic but plausible medical logistics data.

const REGIONS = ["Region A", "Region B", "Region C", "Region D"];
const WAREHOUSES = ["Warehouse A", "Warehouse B", "Warehouse C", "Warehouse D", "Warehouse E"];
const MEDICINE_TYPES = ["Insulin", "Vaccines", "Antibiotics", "Blood Products", "Chemotherapy Drugs"];
const PRIORITY = ["critical", "high", "standard"];
const WEATHER_CONDITIONS = ["clear", "rain", "heavy_rain", "storm", "snow", "fog"];
const DRIVER_STATUS = ["available", "on_route", "resting", "unavailable"];

function rand(min, max) { return Math.random() * (max - min) + min; }
function randInt(min, max) { return Math.floor(rand(min, max + 1)); }
function pick(arr) { return arr[randInt(0, arr.length - 1)]; }
function uuid() { return `DLV-${Date.now().toString(36)}-${randInt(1000, 9999)}`; }

export function generateDeliveries(count = 25, scenario = {}) {
  const deliveries = [];
  const demandMultiplier = scenario.demandSurge?.region
    ? (r) => r === scenario.demandSurge.region ? scenario.demandSurge.factor : 1
    : () => 1;

  for (let i = 0; i < count; i++) {
    const region = pick(REGIONS);
    const adjustedCount = Math.ceil(1 * demandMultiplier(region));

    for (let j = 0; j < adjustedCount; j++) {
      const priority = pick(PRIORITY);
      const scheduledHour = randInt(6, 22);
      const delayMinutes = priority === "critical"
        ? randInt(0, 15)
        : priority === "high"
          ? randInt(0, 45)
          : randInt(0, 90);

      // Randomly make some data incomplete
      const hasMissingData = Math.random() < 0.08;

      deliveries.push({
        id: uuid(),
        region,
        origin: pick(WAREHOUSES),
        destination: `${region} Hospital ${randInt(1, 5)}`,
        medicine: pick(MEDICINE_TYPES),
        priority,
        quantity: randInt(10, 500),
        scheduledTime: `${String(scheduledHour).padStart(2, "0")}:${String(randInt(0, 59)).padStart(2, "0")}`,
        estimatedDelay: delayMinutes,
        requiresColdChain: Math.random() < 0.4,
        weight: hasMissingData ? null : round(rand(2, 50)),
        status: "pending",
      });
    }
  }
  return deliveries;
}

export function generateInventory(scenario = {}) {
  const closedWarehouse = scenario.warehouseClosure?.warehouse;

  return WAREHOUSES.map(wh => ({
    warehouse: wh,
    region: REGIONS[WAREHOUSES.indexOf(wh) % REGIONS.length],
    capacityUsed: wh === closedWarehouse ? 100 : randInt(55, 96),
    totalCapacity: 100,
    stockLevels: Object.fromEntries(
      MEDICINE_TYPES.map(m => [m, randInt(wh === closedWarehouse ? 0 : 20, 500)])
    ),
    operational: wh !== closedWarehouse,
    coldStorageAvailable: wh !== closedWarehouse ? Math.random() > 0.1 : false,
  }));
}

export function generateDrivers(count = 24, scenario = {}) {
  const shortageRate = scenario.driverShortage?.reductionPercent || 0;
  const effectiveCount = Math.ceil(count * (1 - shortageRate / 100));

  const drivers = [];
  for (let i = 0; i < count; i++) {
    const isAvailable = i < effectiveCount;
    drivers.push({
      id: `DRV-${String(i + 1).padStart(3, "0")}`,
      name: `Driver ${i + 1}`,
      region: REGIONS[i % REGIONS.length],
      status: isAvailable ? pick(["available", "available", "on_route"]) : "unavailable",
      hoursWorked: randInt(0, 10),
      maxHours: 12,
      vehicleCapacity: randInt(200, 1000),
      hasColdChainVehicle: Math.random() < 0.3,
    });
  }
  return drivers;
}

export function generateWeather(scenario = {}) {
  return REGIONS.map(region => {
    const isDisrupted = scenario.severeWeather?.regions?.includes(region);
    const condition = isDisrupted
      ? pick(["storm", "heavy_rain", "snow"])
      : pick(["clear", "clear", "clear", "rain", "fog"]);

    return {
      region,
      condition,
      temperature: randInt(-5, 35),
      windSpeed: condition === "storm" ? randInt(60, 120) : randInt(5, 40),
      visibility: ["storm", "heavy_rain", "fog"].includes(condition) ? "low" : "normal",
      riskLevel: isDisrupted ? "high" : condition === "rain" ? "medium" : "low",
      roadCondition: isDisrupted ? "hazardous" : "normal",
    };
  });
}

export function generateScenario(name) {
  const scenarios = {
    normal: {},
    demandSurge: {
      demandSurge: { region: "Region A", factor: 1.4 },
    },
    warehouseClosure: {
      warehouseClosure: { warehouse: "Warehouse D" },
    },
    driverShortage: {
      driverShortage: { reductionPercent: 30 },
    },
    severeWeather: {
      severeWeather: { regions: ["Region B", "Region C"] },
    },
    compound: {
      demandSurge: { region: "Region A", factor: 1.3 },
      driverShortage: { reductionPercent: 20 },
      severeWeather: { regions: ["Region C"] },
    },
  };
  return scenarios[name] || scenarios.normal;
}

function round(n) { return Math.round(n * 100) / 100; }
