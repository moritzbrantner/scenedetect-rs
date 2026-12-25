const SELECT_ID = "benchmark-snapshot";
const DESCRIPTION_ID = "benchmark-description";
const STATUS_ID = "benchmark-status";
const META_ID = "benchmark-meta";
const ROWS_ID = "benchmark-rows";
const RAW_LINK_ID = "benchmark-raw-link";

const corpusOrder = new Map([
  ["generated", 0],
  ["real", 1],
]);

let activeSnapshotRequest = 0;

function formatSeconds(value) {
  if (!Number.isFinite(value)) return "n/a";
  if (value < 1) return `${(value * 1000).toFixed(0)} ms`;
  return `${value.toFixed(2)} s`;
}

const detectorNames = {
  "detect-content": "Content",
  "detect-adaptive": "Adaptive",
  "detect-threshold": "Threshold",
  "detect-hist": "Histogram",
  "detect-hash": "Perceptual hash",
};

const corpusNames = { generated: "generated clip", real: "real video" };

// "generated-content-hard-cuts" reads as "Content hard cuts, generated clip".
function videoName(caseData) {
  const words = caseData.id.replace(/^generated-/u, "").replaceAll("-", " ");
  const corpus = corpusNames[caseData.corpus] ?? caseData.corpus;
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}, ${corpus}`;
}

function shortRatio(ratio) {
  return Number(ratio.toFixed(ratio < 2 ? 2 : 1));
}

function corpusConclusion(cases, corpus) {
  const ratios = cases.filter((item) => item.corpus === corpus).map((item) => Number(item.ratio));
  if (!ratios.length) return "";
  const low = shortRatio(Math.min(...ratios));
  const high = shortRatio(Math.max(...ratios));
  const range = low === high ? `${low}` : `${low} to ${high}`;
  const videos =
    corpus === "real"
      ? `${ratios.length} excerpt${ratios.length === 1 ? "" : "s"} of real video`
      : `${ratios.length} very short generated clip${ratios.length === 1 ? "" : "s"}`;
  return `${range} times as fast on ${videos}`;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
}

function snapshotAgeDays(value) {
  const generated = new Date(value);
  if (Number.isNaN(generated.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - generated.getTime()) / 86_400_000));
}

function ratioLabel(caseData) {
  const ratio = Number(caseData.ratio);
  if (!Number.isFinite(ratio) || ratio === 0) return "n/a";
  if (caseData.winner === "candidate") return `${shortRatio(ratio)} times as fast`;
  if (caseData.winner === "reference") return `Slower: takes ${shortRatio(1 / ratio)} times as long`;
  return "About the same";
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

function renderStatus(entry, snapshot) {
  const conclusions = [...corpusOrder.keys()]
    .map((corpus) => corpusConclusion(snapshot.cases, corpus))
    .filter(Boolean);
  const version = snapshot.reference_oracle.split("==").at(-1);
  document.getElementById(STATUS_ID).textContent = conclusions.length
    ? `In this measurement scenedetect-rs was ${conclusions.join(", and ")}, compared with PySceneDetect ${version}.`
    : "This measurement holds no times.";

  const ageDays = snapshotAgeDays(snapshot.generated_at);
  const age = ageDays === null ? "" : ` Measured ${ageDays} day${ageDays === 1 ? "" : "s"} ago.`;
  document.getElementById(DESCRIPTION_ID).textContent = `${entry.description}${age}`;
}

function renderMeta(snapshot) {
  const meta = document.getElementById(META_ID);
  meta.replaceChildren();
  const { warmup, runs } = snapshot.settings;
  const dirty = snapshot.candidate_ref.endsWith("-dirty");
  addMetaRow(meta, "Date", `${formatDate(snapshot.generated_at)} UTC`);
  addMetaRow(meta, "Machine", snapshot.source.machine_label);
  addMetaRow(
    meta,
    "Runs",
    `Average of ${runs} per video and tool, after ${warmup} run${warmup === 1 ? "" : "s"} that ${warmup === 1 ? "was" : "were"} not counted`,
  );
  addMetaRow(
    meta,
    "scenedetect-rs version",
    dirty
      ? `commit ${snapshot.candidate_ref.replace(/-dirty$/u, "")} with changes that were not committed, so not an exact version`
      : `commit ${snapshot.candidate_ref}`,
  );
  addMetaRow(meta, "Compared with", snapshot.reference_oracle);
  addMetaRow(meta, "Command", snapshot.source.command);
}

function sortCases(cases) {
  return [...cases].sort((left, right) => {
    const corpusDelta = (corpusOrder.get(left.corpus) ?? 99) - (corpusOrder.get(right.corpus) ?? 99);
    return corpusDelta || left.id.localeCompare(right.id);
  });
}

function renderRows(snapshot) {
  const rows = document.getElementById(ROWS_ID);
  rows.replaceChildren();
  if (snapshot.cases.length === 0) {
    rows.innerHTML = '<tr><td colspan="5">This measurement holds no times.</td></tr>';
    return;
  }

  for (const caseData of sortCases(snapshot.cases)) {
    const row = document.createElement("tr");
    for (const [name, value] of [
      ["Video", videoName(caseData)],
      ["Detector", detectorNames[caseData.detector] ?? caseData.detector],
      ["PySceneDetect", formatSeconds(Number(caseData.reference_mean_seconds))],
      ["scenedetect-rs", formatSeconds(Number(caseData.candidate_mean_seconds))],
      ["Result", ratioLabel(caseData)],
    ]) {
      const cell = document.createElement("td");
      cell.dataset.label = name;
      cell.textContent = value;
      row.append(cell);
    }
    row.firstElementChild.title = caseData.id;
    row.lastElementChild.className = `winner-${caseData.winner}`;
    rows.append(row);
  }
}

function validateSnapshot(snapshot) {
  if (!snapshot || snapshot.schema_version !== 1 || !Array.isArray(snapshot.cases)) {
    throw new Error("Unsupported benchmark snapshot schema.");
  }
  if (!snapshot.source || !snapshot.settings) throw new Error("Benchmark provenance is incomplete.");
}

async function fetchJson(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function renderUnavailable(message = "Not available right now.") {
  document.getElementById(DESCRIPTION_ID).textContent = message;
  document.getElementById(STATUS_ID).textContent =
    "The measurements could not be loaded. Reload the page to try again.";
  document.getElementById(META_ID).replaceChildren();
  document.getElementById(ROWS_ID).innerHTML = '<tr><td colspan="5">Not available right now.</td></tr>';
  document.getElementById(RAW_LINK_ID).href = "data/benchmark-history.json";
}

async function renderSnapshot(entry) {
  const requestId = ++activeSnapshotRequest;
  document.getElementById(DESCRIPTION_ID).textContent = `Loading ${entry.label}…`;

  try {
    const snapshot = await fetchJson(`data/${entry.path}`);
    validateSnapshot(snapshot);
    if (requestId !== activeSnapshotRequest) return;

    document.getElementById(RAW_LINK_ID).href = `data/${entry.path}`;
    renderStatus(entry, snapshot);
    renderMeta(snapshot);
    renderRows(snapshot);
  } catch (error) {
    if (requestId !== activeSnapshotRequest) return;
    console.error(error);
    renderUnavailable();
  }
}

function selectedSnapshotId(historyManifest) {
  const requested = new URLSearchParams(window.location.search).get("snapshot");
  return historyManifest.snapshots.some((entry) => entry.id === requested)
    ? requested
    : historyManifest.default_snapshot;
}

function renderSelector(historyManifest) {
  const select = document.getElementById(SELECT_ID);
  select.replaceChildren();
  for (const entry of historyManifest.snapshots) {
    const option = document.createElement("option");
    option.value = entry.id;
    option.textContent = entry.label;
    select.append(option);
  }
  select.value = selectedSnapshotId(historyManifest);
  select.addEventListener("change", () => {
    const entry = historyManifest.snapshots.find((item) => item.id === select.value);
    if (!entry) return;
    const url = new URL(window.location.href);
    url.searchParams.set("snapshot", entry.id);
    window.history.replaceState({}, "", url);
    void renderSnapshot(entry);
  });
}

async function loadBenchmarkHistory() {
  try {
    const historyManifest = await fetchJson("data/benchmark-history.json");
    if (historyManifest?.schema_version !== 1 || !Array.isArray(historyManifest.snapshots)) {
      throw new Error("Unsupported benchmark history schema");
    }
    renderSelector(historyManifest);
    const entry = historyManifest.snapshots.find((item) => item.id === selectedSnapshotId(historyManifest));
    if (!entry) throw new Error("Default benchmark snapshot is missing");
    await renderSnapshot(entry);
  } catch (error) {
    renderUnavailable();
  }
}

loadBenchmarkHistory();
