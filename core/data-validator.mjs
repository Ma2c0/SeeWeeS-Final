// ─── Data Validator ───
// Schema validation + data profiling layer.
// Runs BEFORE DataAgent to reject or warn about incompatible data.

const REQUIRED_DELIVERY_FIELDS = ["region", "destination", "medicine", "priority"];
const IMPORTANT_DELIVERY_FIELDS = ["scheduledTime", "estimatedDelay", "requiresColdChain", "weight"];
const UNKNOWN_SENTINEL = "Unknown";

// Known medical logistics keywords (EN + CN)
const MEDICAL_HINTS = [
  "medicine", "drug", "insulin", "vaccine", "antibiotic", "blood", "chemotherapy",
  "pharmaceutical", "medication", "cold chain", "hospital", "clinic", "patient",
  "药品", "药物", "胰岛素", "疫苗", "抗生素", "血液", "化疗", "医院", "冷链", "配送",
];

export function validateUploadedData(parsedData, rawFiles) {
  const issues = [];
  const warnings = [];
  const fileReports = [];

  // ── 1. Check if data looks like medical logistics ──
  const allText = rawFiles.map(f => f.filename + " " + f.buffer.toString("utf-8").slice(0, 2000)).join(" ").toLowerCase();
  const medicalScore = MEDICAL_HINTS.filter(h => allText.includes(h.toLowerCase())).length;
  const isMedicalData = medicalScore >= 2;

  if (!isMedicalData) {
    warnings.push({
      type: "schema_mismatch",
      severity: "high",
      message: `Uploaded data does not appear to be medical logistics data. ` +
        `Medical keyword match: ${medicalScore}/${MEDICAL_HINTS.length}. ` +
        `System will attempt analysis but results may not be meaningful.`,
    });
  }

  // ── 2. Validate deliveries ──
  const deliveries = parsedData.deliveries;

  if (deliveries.length === 0) {
    issues.push({
      type: "no_deliveries",
      severity: "critical",
      message: "No delivery data found. At least one delivery record is required.",
    });
  } else {
    // Check field coverage
    const fieldCoverage = {};
    const allFields = [...REQUIRED_DELIVERY_FIELDS, ...IMPORTANT_DELIVERY_FIELDS];

    for (const field of allFields) {
      const filled = deliveries.filter(d => {
        const val = d[field];
        return val !== null && val !== undefined && val !== UNKNOWN_SENTINEL && val !== "" && val !== 0;
      }).length;
      fieldCoverage[field] = {
        filled,
        total: deliveries.length,
        percent: Math.round((filled / deliveries.length) * 100),
      };
    }

    // Required fields: reject if < 30% coverage
    for (const field of REQUIRED_DELIVERY_FIELDS) {
      const cov = fieldCoverage[field];
      if (cov.percent < 30) {
        issues.push({
          type: "missing_required_field",
          severity: "critical",
          field,
          message: `Required field "${field}" has only ${cov.percent}% coverage (${cov.filled}/${cov.total} records). ` +
            `Minimum 30% required for meaningful analysis.`,
        });
      } else if (cov.percent < 70) {
        warnings.push({
          type: "low_field_coverage",
          severity: "medium",
          field,
          message: `Field "${field}" has ${cov.percent}% coverage. Some analysis may be limited.`,
        });
      }
    }

    // Important fields: warn if low coverage
    for (const field of IMPORTANT_DELIVERY_FIELDS) {
      const cov = fieldCoverage[field];
      if (cov.percent < 10) {
        warnings.push({
          type: "missing_important_field",
          severity: "medium",
          field,
          message: `Field "${field}" has ${cov.percent}% coverage. Default values will be used.`,
          defaultUsed: true,
        });
      }
    }

    // Check region diversity
    const regions = new Set(deliveries.map(d => d.region).filter(r => r !== UNKNOWN_SENTINEL));
    if (regions.size === 0) {
      issues.push({
        type: "no_regions",
        severity: "critical",
        message: "No valid region data found. All deliveries have unknown regions. " +
          "Route planning requires region information.",
      });
    } else if (regions.size === 1) {
      warnings.push({
        type: "single_region",
        severity: "low",
        message: `All deliveries are in a single region: "${[...regions][0]}". Multi-region analysis will be limited.`,
      });
    }

    // Check for unreasonable size
    if (deliveries.length > 50000) {
      warnings.push({
        type: "large_dataset",
        severity: "low",
        message: `Large dataset: ${deliveries.length.toLocaleString()} records. Processing may take longer.`,
      });
    }

    fileReports.push({
      type: "deliveries",
      count: deliveries.length,
      fieldCoverage,
      regions: [...regions],
    });
  }

  // ── 3. Report on other data types ──
  if (parsedData.inventory.length > 0) {
    fileReports.push({ type: "inventory", count: parsedData.inventory.length });
  }
  if (parsedData.drivers.length > 0) {
    fileReports.push({ type: "drivers", count: parsedData.drivers.length });
  }
  if (parsedData.weather.length > 0) {
    fileReports.push({ type: "weather", count: parsedData.weather.length });
  }

  // ── 4. Determine overall validity ──
  const criticalIssues = issues.filter(i => i.severity === "critical");
  const valid = criticalIssues.length === 0;

  return {
    valid,
    issues,
    warnings,
    fileReports,
    isMedicalData,
    medicalScore,
    summary: valid
      ? `Data validation passed with ${warnings.length} warning(s).`
      : `Data validation failed: ${criticalIssues.length} critical issue(s) found.`,
  };
}

// ── Calculate proper data quality score ──
export function calculateDataQuality(deliveries) {
  if (deliveries.length === 0) return 0;

  const fields = ["region", "origin", "destination", "medicine", "priority",
    "quantity", "scheduledTime", "estimatedDelay", "requiresColdChain", "weight"];

  let totalChecks = deliveries.length * fields.length;
  let validChecks = 0;

  for (const d of deliveries) {
    for (const f of fields) {
      const val = d[f];
      if (val !== null && val !== undefined && val !== UNKNOWN_SENTINEL && val !== "") {
        // For weight: check it's not just the augmented default
        if (f === "weight" && d._augmented) continue;
        validChecks++;
      }
    }
  }

  return Math.round((validChecks / totalChecks) * 100);
}
