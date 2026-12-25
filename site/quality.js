const QUALITY_STATUS_ID = "quality-status";
const QUALITY_META_ID = "quality-meta";
const QUALITY_ROWS_ID = "quality-case-rows";
const DIVERGENCES_ID = "quality-divergences";
const QUALITY_RAW_LINK_ID = "quality-raw-link";

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
}

function addMetaRow(meta, term, description) {
  const row = document.createElement("div");
  const dt = document.createElement("dt");
  const dd = document.createElement("dd");
  dt.textContent = term;
  dd.textContent = description;
  row.append(dt, dd);
  meta.append(row);
}

function renderStatus(snapshot) {
  const totals = snapshot.totals;
  const status = document.getElementById(QUALITY_STATUS_ID);
  const oracle = oracleName(snapshot);
  if (totals.false_positives === 0 && totals.false_negatives === 0) {
    const largest = Math.max(0, ...snapshot.cases.map((item) => item.max_absolute_delta_frames));
    status.textContent =
      `Yes, in all ${totals.cases} test clips. scenedetect-rs found the ${totals.reference_boundaries} cuts that ${oracle} finds, ` +
      `${largest === 0 ? "at exactly the same frame" : `at most ${frames(largest)} apart`}, and no others.`;
  } else {
    status.textContent =
      `Not always. In ${totals.cases} test clips, ${totals.matched_boundaries} of the ${totals.reference_boundaries} cuts that ${oracle} finds were found, ` +
      `${totals.false_negatives} were missed and ${totals.false_positives} were extra.`;
  }
}

function oracleName(snapshot) {
  return `PySceneDetect ${snapshot.reference_oracle.split("==").at(-1)}`;
}

function frames(count) {
  return `${count} frame${count === 1 ? "" : "s"}`;
}

const detectorNames = {
  content: "Content",
  adaptive: "Adaptive",
  threshold: "Threshold",
  hist: "Histogram",
  hash: "Perceptual hash",
};

// "generated-content-hue-only" reads as "Content hue only".
function clipName(id) {
  const words = id.replace(/^generated-/u, "").replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function caseResult(item) {
  const problems = [];
  if (item.false_negative_count) problems.push(`${item.false_negative_count} missed`);
  if (item.false_positive_count) problems.push(`${item.false_positive_count} extra`);
  if (problems.length) return `✕ ${problems.join(", ")}`;
  return item.reference_boundary_count ? "✓ Same" : "✓ Same: no cut, as expected";
}

function renderMeta(snapshot) {
  const meta = document.getElementById(QUALITY_META_ID);
  meta.replaceChildren();
  addMetaRow(meta, "Date", `${formatDate(snapshot.generated_at)} UTC`);
  addMetaRow(meta, "scenedetect-rs version", `commit ${snapshot.candidate_ref}`);
  addMetaRow(meta, "Compared with", snapshot.reference_oracle);
  addMetaRow(meta, "Test clips", snapshot.source.manifest);
  addMetaRow(meta, "Machine", snapshot.source.machine_label);
}

function renderCases(snapshot) {
  const rows = document.getElementById(QUALITY_ROWS_ID);
  rows.replaceChildren();
  for (const item of snapshot.cases) {
    const row = document.createElement("tr");
    const values = [
      ["Clip", clipName(item.id)],
      ["Detector", detectorNames[item.detector] ?? item.detector],
      ["Result", caseResult(item)],
      ["Cuts found by both", `${item.matched_boundary_count} of ${item.reference_boundary_count}`],
      [
        "Largest offset",
        item.matched_boundary_count
          ? `${frames(item.max_absolute_delta_frames)} (${item.configuration.tolerance_frames} allowed)`
          : "–",
      ],
    ];
    for (const [name, value] of values) {
      const cell = document.createElement("td");
      cell.dataset.label = name;
      cell.textContent = String(value);
      row.append(cell);
    }
    row.firstElementChild.title = item.id;
    rows.append(row);
  }
}

function renderDivergences(snapshot) {
  const container = document.getElementById(DIVERGENCES_ID);
  container.replaceChildren();
  if (snapshot.worst_divergences.length === 0) {
    const paragraph = document.createElement("p");
    paragraph.textContent =
      "None in this comparison. When one turns up, it is listed here with the command that shows it, and gets a test when it is fixed.";
    container.append(paragraph);
    return;
  }

  const list = document.createElement("ol");
  list.className = "divergence-list";
  for (const item of snapshot.worst_divergences) {
    const entry = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = `${clipName(item.case)}: ${String(item.kind).replaceAll("_", " ")}`;
    const details = document.createElement("p");
    const position = item.timecode ? ` at ${item.timecode}` : "";
    const delta = item.absolute_delta_frames !== undefined ? `, ${frames(item.absolute_delta_frames)} apart` : "";
    details.textContent = `${detectorNames[item.detector] ?? item.detector}${position}${delta}`;
    const reproduce = document.createElement("code");
    reproduce.textContent = item.reproduction_command;
    entry.append(title, details, reproduce);
    list.append(entry);
  }
  container.append(list);
}

function renderUnavailable() {
  document.getElementById(QUALITY_STATUS_ID).textContent =
    "The comparison could not be loaded. Reload the page to try again.";
  document.getElementById(QUALITY_META_ID).replaceChildren();
  document.getElementById(QUALITY_ROWS_ID).innerHTML = '<tr><td colspan="5">Not available right now.</td></tr>';
  document.getElementById(DIVERGENCES_ID).textContent = "Not available right now.";
}

async function loadQuality() {
  try {
    const response = await fetch("data/quality.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const snapshot = await response.json();
    if (snapshot?.schema_version !== 1 || !snapshot.source?.report_only || !Array.isArray(snapshot.cases) || !Array.isArray(snapshot.worst_divergences)) {
      throw new Error("Unsupported quality snapshot schema");
    }
    renderStatus(snapshot);
    renderMeta(snapshot);
    renderCases(snapshot);
    renderDivergences(snapshot);
    document.getElementById(QUALITY_RAW_LINK_ID).href = "data/quality.json";
  } catch (error) {
    console.error(error);
    renderUnavailable();
  }
}

loadQuality();
