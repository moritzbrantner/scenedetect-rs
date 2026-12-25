const DETECTOR_ROWS_ID = "capability-detector-rows";
const SURFACES_ID = "capability-surfaces";
const SOURCE_ID = "capability-source";
const CASES_URL =
  "https://github.com/moritzbrantner/scenedetect-rs/blob/main/tests/parity/cases.toml";

const statusLabels = {
  supported: "✓ Works",
  "not-claimed": "– Not promised",
  unsupported: "✕ Not supported",
};

function labelStatus(status) {
  return statusLabels[status] ?? status;
}

function addCell(row, name) {
  const cell = document.createElement("td");
  cell.dataset.label = name;
  row.append(cell);
  return cell;
}

function renderDetectors(manifest) {
  const rows = document.getElementById(DETECTOR_ROWS_ID);
  rows.replaceChildren();

  for (const detector of manifest.detectors) {
    const row = document.createElement("tr");
    const code = document.createElement("code");
    code.textContent = detector.command;
    addCell(row, "Command").append(code);

    const status = document.createElement("span");
    status.className = `evidence-status ${detector.status}`;
    status.textContent = labelStatus(detector.status);
    addCell(row, "Status").append(status);

    addCell(row, "Tested on").textContent = detector.verified_behavior;

    const tests = document.createElement("a");
    tests.href = CASES_URL;
    tests.textContent = `${detector.case_ids.length} test${detector.case_ids.length === 1 ? "" : "s"}`;
    tests.title = detector.case_ids.join(", ");
    addCell(row, "Tests").append(tests);
    rows.append(row);
  }
}

function renderSurfaces(manifest) {
  const container = document.getElementById(SURFACES_ID);
  container.replaceChildren();

  for (const surface of manifest.surfaces) {
    const entry = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    const status = document.createElement("span");
    status.className = `evidence-status ${surface.status}`;
    status.textContent = labelStatus(surface.status);
    term.textContent = surface.name;
    term.append(" ", status);

    const guarantee = document.createElement("p");
    guarantee.textContent = surface.guarantee;
    const link = document.createElement("a");
    link.href = surface.evidence_href;
    link.textContent = "More";
    link.setAttribute("aria-label", `More about: ${surface.name}`);
    description.append(guarantee, link);
    entry.append(term, description);
    container.append(entry);
  }
}

function renderSource(manifest) {
  const supported = manifest.detectors.filter((detector) => detector.status === "supported");
  const tests = supported.reduce((total, detector) => total + detector.case_ids.length, 0);
  const version = manifest.reference_oracle.split("==").at(-1);
  const all = supported.length === manifest.detectors.length;
  document.getElementById(SOURCE_ID).textContent =
    `${all ? "All" : `${supported.length} of`} ${manifest.detectors.length} PySceneDetect ${version} detectors work, on the command line and in the browser. ` +
    `On the command line, ${tests} tests check that the scene list is the same as PySceneDetect’s.`;
}

function renderUnavailable() {
  document.getElementById(SOURCE_ID).textContent =
    "The feature list could not be loaded. Reload the page, or read it in the README on GitHub.";
  const rows = document.getElementById(DETECTOR_ROWS_ID);
  rows.innerHTML = '<tr><td colspan="4">Not available right now.</td></tr>';
  document.getElementById(SURFACES_ID).replaceChildren();
}

async function loadCapabilities() {
  try {
    const response = await fetch("data/capabilities.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const manifest = await response.json();
    if (
      manifest?.schema_version !== 1 ||
      !Array.isArray(manifest.detectors) ||
      !Array.isArray(manifest.surfaces)
    ) {
      throw new Error("Unsupported capability manifest schema");
    }
    renderSource(manifest);
    renderDetectors(manifest);
    renderSurfaces(manifest);
  } catch (error) {
    console.error(error);
    renderUnavailable();
  }
}

loadCapabilities();
