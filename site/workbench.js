import { createAnalysisWorker } from "./analysis-worker-client.js";
import { formatClock } from "./format-clock.js";
import { createKeyboardController } from "./keyboard-controls.js";
import { createLocalFramePreviewer } from "./local-frame-previewer.js";
import { createResultsOverview } from "./review-overview.js";
import { createReviewWorkspace } from "./review-workspace.js";
import { scrollIntoView } from "./scroll-into-view.js";
import {
  fingerprintsMatch,
  listRunSnapshots,
  loadWorkbenchSettings,
  mediaFingerprint,
  reviewRestorationResult,
  saveRunSnapshot,
  saveWorkbenchSettings,
  settingsMatch,
} from "./session-store.js";
import { seekPresentedVideoFrame, waitForFirstVideoFrame } from "./video-frame-sync.js";

const videoFile = document.getElementById("video-file");
const useSampleButton = document.getElementById("use-sample");
const playerSection = document.getElementById("player");
const video = document.getElementById("video-preview");
const canvas = document.getElementById("analysis-canvas");
const context = canvas.getContext("2d", { willReadFrequently: true });
const videoMeta = document.getElementById("video-meta");
const analysisFps = document.getElementById("analysis-fps");
const maxDimension = document.getElementById("max-dimension");
const detector = document.getElementById("detector");
const minSceneLen = document.getElementById("min-scene-len");
const minScenePolicy = document.getElementById("min-scene-policy");
const minSceneTime = document.getElementById("min-scene-time");
const detectorControls = document.getElementById("detector-controls");
const detectorMainFields = document.getElementById("detector-main-fields");
const detectorMoreFields = document.getElementById("detector-more-fields");
const detectorHint = document.getElementById("detector-hint");
const resetSettingsButton = document.getElementById("reset-settings");
const runButton = document.getElementById("run-analysis");
const cancelButton = document.getElementById("cancel-analysis");
const progress = document.getElementById("analysis-progress");
const progressText = document.getElementById("analysis-progress-text");
const status = document.getElementById("analysis-status");
const resultsSection = document.getElementById("results");
const resultsHeading = document.getElementById("results-heading");
const exportStatus = document.getElementById("export-status");
const resultSummary = document.getElementById("result-summary");
const sceneRows = document.getElementById("scene-rows");
const boundaryReview = document.getElementById("boundary-review");
const boundaryReviewSummary = document.getElementById("boundary-review-summary");
const boundaryRows = document.getElementById("boundary-rows");
const timelineTrack = document.getElementById("scene-timeline");
const timelineZoomOut = document.getElementById("timeline-zoom-out");
const timelineZoomFit = document.getElementById("timeline-zoom-fit");
const timelineZoomIn = document.getElementById("timeline-zoom-in");
const timelineStatus = document.getElementById("timeline-status");
const reviewStatus = document.getElementById("review-status");
const compareStatus = document.getElementById("compare-status");
const compareRun = document.getElementById("compare-run");
const saveRunButton = document.getElementById("save-run");
const importSessionButton = document.getElementById("import-session-button");
const importSessionFile = document.getElementById("import-session-file");
const keyboardBindings = document.getElementById("keyboard-bindings");

const MAX_SAMPLES = 200_000;
const DEFAULT_ANALYSIS_FPS = 6;
const DEFAULT_MAX_DIMENSION = 320;
// The detectors default to 15 frames, which is 0.6 s of 25 fps video. At the few pictures per
// second checked here the same 15 would drop every scene under 2.5 s, so the page keeps the time.
const DEFAULT_MIN_SCENE_SECONDS = 0.6;
const SAMPLE_CLIP_URL = "assets/sample-clip.webm";
const MAX_THUMBNAILS = 120;
const analysis = createAnalysisWorker();

const detectorHints = {
  content:
    "Compares colour and brightness from one picture to the next. A good first choice for hard cuts.",
  adaptive:
    "Compares each change with the changes just before and after it, so camera movement is less often taken for a cut.",
  threshold: "Finds fades to and from black. It does not find hard cuts.",
  histogram: "Compares how many bright and dark areas each picture has, wherever they are.",
  hash: "Compares the rough shapes in each picture. A change of colour alone is not a cut.",
};

const colorWeightFields = [
  { key: "luma_only", label: "Compare brightness only", type: "checkbox" },
  { key: "weights.hue", label: "Weight of colour tone (hue)", step: "any", min: "0" },
  { key: "weights.saturation", label: "Weight of colour strength", step: "any", min: "0" },
  { key: "weights.luminance", label: "Weight of brightness", step: "any", min: "0" },
  { key: "weights.edges", label: "Weight of edges", step: "any", min: "0" },
];

const reviewThresholdField = {
  key: "review_threshold",
  label: "List close calls from this score",
  step: "any",
  min: "0",
  optional: true,
};

// The first field of each detector is always shown; the others sit under "More settings".
const detectorFields = {
  content: [
    {
      key: "threshold",
      label: "Threshold",
      hint: "How different two pictures must be. Lower finds more cuts, higher finds fewer.",
      step: "any",
      min: "0",
    },
    reviewThresholdField,
    ...colorWeightFields,
  ],
  adaptive: [
    {
      key: "threshold",
      label: "Threshold",
      hint: "How many times larger than its surroundings a change must be. Lower finds more cuts.",
      step: "any",
      min: "0",
    },
    reviewThresholdField,
    { key: "min_content_val", label: "Ignore changes smaller than", step: "any", min: "0" },
    { key: "frame_window", label: "Pictures compared on each side", step: "1", min: "1" },
    ...colorWeightFields,
  ],
  threshold: [
    {
      key: "threshold",
      label: "Threshold",
      hint: "Brightness from 0 to 255. A picture darker than this counts as black.",
      step: "any",
      min: "0",
    },
    {
      key: "fade_bias",
      label: "Where in the black part to cut (−1 start, 1 end)",
      step: "any",
      min: "-1",
      max: "1",
    },
    { key: "add_last_scene", label: "Cut at a fade-out that ends the video", type: "checkbox" },
  ],
  histogram: [
    {
      key: "threshold",
      label: "Threshold",
      hint: "How different two pictures must be. Lower finds more cuts, higher finds fewer.",
      step: "any",
      min: "0",
    },
    { key: "bins", label: "Brightness steps compared", step: "1", min: "1" },
  ],
  hash: [
    {
      key: "threshold",
      label: "Threshold",
      hint: "From 0 to 1: how different the shapes must be. Lower finds more cuts.",
      step: "any",
      min: "0",
      max: "1",
    },
    { key: "size", label: "Detail of the shapes compared", step: "1", min: "1" },
    { key: "lowpass", label: "Blur before comparing", step: "1", min: "1" },
  ],
};

let selectedFile = null;
let videoReady = false;
let selectionGeneration = 0;
let thumbnailController = null;
let shownScenesKey = "";
const sceneThumbnails = new Map();
let objectUrl = null;
let activeAbortController = null;
let running = false;
let workerReady = false;
let currentOutput = null;
let currentResultFps = null;
let currentRunSettings = null;
let currentDetectorDefaults = null;
let renderGeneration = 0;
let settingsHydrated = false;
let settingsTimer = null;
let pendingImportedSession = null;

function getPath(object, path) {
  return path.split(".").reduce((value, part) => value?.[part], object);
}

function setPath(object, path, value) {
  const parts = path.split(".");
  let target = object;
  for (const part of parts.slice(0, -1)) {
    target[part] ??= {};
    target = target[part];
  }
  target[parts.at(-1)] = value;
}

// The time format of the exported files. On the page, formatClock is shorter to read.
function formatTime(seconds) {
  const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${secs
    .toFixed(3)
    .padStart(6, "0")}`;
}

function formatCandidateStatus(value) {
  if (value === "accepted") {
    return "Counted as a cut";
  }
  if (value === "suppressed_min_scene_len") {
    return "Dropped: too close to another cut";
  }
  if (value === "near_miss") {
    return "Just under the threshold";
  }
  return value;
}

function presentedTimeForSample(sample, fallbackFps) {
  const numeric = Number(sample);
  const exact = currentOutput?.presented_samples?.find((entry) => Number(entry.sample) === numeric);
  if (exact) {
    return Number(exact.media_time_seconds);
  }
  if (
    currentOutput?.detection?.scene_list?.scenes?.at(-1)?.end === numeric &&
    Number.isFinite(video.duration)
  ) {
    return video.duration;
  }
  return numeric / fallbackFps;
}

const thumbnailer = createLocalFramePreviewer(video, {
  cacheLimit: MAX_THUMBNAILS,
  maxWidth: 240,
  maxHeight: 135,
  quality: 0.8,
});

const sceneKey = (scene) => `${scene.start}-${scene.end}`;

const resultsOverview = createResultsOverview({
  onSceneOpen(scene) {
    reviewWorkspace.selectScene(scene.sceneNumber - 1);
    scrollIntoView(playerSection, "start");
  },
  thumbnailFor: (scene) => sceneThumbnails.get(sceneKey(scene)),
  video,
  sceneRows,
  boundaryRows,
  boundaryReview,
  boundaryReviewSummary,
  formatTime: formatClock,
  formatCandidateStatus,
  mediaTimeForSample: presentedTimeForSample,
});

const reviewWorkspace = createReviewWorkspace({
  video,
  timelineTrack,
  timelineZoomOut,
  timelineZoomFit,
  timelineZoomIn,
  timelineStatus,
  reviewStatus,
  compareStatus,
  formatTime: formatClock,
  formatExportTime: formatTime,
  thumbnailFor: (scene) => sceneThumbnails.get(sceneKey(scene)),
  onScenesChange: showScenes,
});

// Shows the scenes, including the visitor's edits, in the heading, the list and the timeline.
function showScenes(scenes, { canAccept, canReject, canReset }) {
  for (const [action, enabled] of [
    ["accept", canAccept],
    ["reject", canReject],
    ["reset", canReset],
    ["previous-cut", scenes.length > 1],
    ["next-cut", scenes.length > 1],
    ["merge-previous", scenes.length > 1],
    ["merge-next", scenes.length > 1],
  ]) {
    document.querySelector(`button[data-review-action="${action}"]`).disabled = !enabled;
  }
  const key = scenes.map(sceneKey).join(" ");
  if (!scenes.length || key === shownScenesKey) {
    return;
  }
  shownScenesKey = key;
  const cuts = scenes.length - 1;
  resultsHeading.textContent = cuts
    ? `${scenes.length} scenes, ${cuts} cut${cuts === 1 ? "" : "s"}`
    : "No cuts found";
  resultsOverview.renderScenes(scenes, currentResultFps);
  void loadSceneThumbnails(scenes);
}

async function loadSceneThumbnails(scenes) {
  thumbnailController?.abort();
  thumbnailController = new AbortController();
  const { signal } = thumbnailController;
  for (const scene of scenes.slice(0, MAX_THUMBNAILS)) {
    if (sceneThumbnails.has(sceneKey(scene))) {
      continue;
    }
    try {
      // The middle of a scene shows it better than its first picture, which may still be a fade.
      const middle = Math.floor((Number(scene.start) + Number(scene.end)) / 2);
      const url = await thumbnailer.capture(presentedTimeForSample(middle, currentResultFps), {
        signal,
      });
      if (signal.aborted) {
        return;
      }
      sceneThumbnails.set(sceneKey(scene), url);
      resultsOverview.setSceneThumbnail(scene, url);
      reviewWorkspace.setSceneThumbnail(scene, url);
    } catch (error) {
      if (error?.name === "AbortError") {
        return;
      }
      console.warn("Unable to draw a scene picture", error);
    }
  }
}

function clearResults() {
  currentOutput = null;
  currentResultFps = null;
  currentRunSettings = null;
  thumbnailController?.abort();
  sceneThumbnails.clear();
  shownScenesKey = "";
  resultsOverview.reset();
  reviewWorkspace.reset();
  resultsSection.hidden = true;
  boundaryReview.hidden = true;
  exportStatus.textContent = "";
}

createKeyboardController({
  container: keyboardBindings,
  actions: {
    previous_boundary: () => reviewWorkspace.seekBoundary(-1),
    next_boundary: () => reviewWorkspace.seekBoundary(1),
    previous_scene: () => reviewWorkspace.seekScene(-1),
    next_scene: () => reviewWorkspace.seekScene(1),
    play_pause: () => {
      if (running) {
        return;
      }
      if (video.paused) {
        void video.play();
      } else {
        video.pause();
      }
    },
    accept_boundary: () => reviewWorkspace.acceptSelectedBoundary(),
    reject_boundary: () => reviewWorkspace.rejectSelectedBoundary(),
    add_cut: () => reviewWorkspace.addCutAtPlayhead(),
    merge_next: () => reviewWorkspace.mergeSelectedWithNext(),
    zoom_in: () => reviewWorkspace.zoomBy(0.5),
    zoom_out: () => reviewWorkspace.zoomBy(-0.5),
  },
});

function updateRunState() {
  runButton.disabled = running || !workerReady || !currentDetectorDefaults || !videoReady;
  runButton.textContent = currentOutput ? "Find cuts again" : "Find cuts";
  cancelButton.disabled = !running;
  cancelButton.hidden = !running;
  progress.hidden = !running;
  progressText.hidden = !running;
  videoFile.disabled = running;
  importSessionButton.disabled = running;
  useSampleButton.disabled = running || !workerReady || !currentDetectorDefaults;
  resetSettingsButton.disabled = running || !currentDetectorDefaults;
  detector.disabled = running;
  video.controls = !running;
  video.setAttribute("aria-busy", String(running));
  for (const element of [analysisFps, maxDimension, minSceneLen, minScenePolicy]) {
    element.disabled = running;
  }
  for (const input of detectorControls.querySelectorAll("input, select")) {
    input.disabled = running;
  }
}

function updateMinSceneTime() {
  const fps = Number(analysisFps.value);
  const frames = minSceneFrames();
  if (Number.isFinite(fps) && fps > 0 && Number.isInteger(frames) && frames >= 0) {
    minSceneTime.textContent = frames
      ? `A cut closer than ${Number((frames / fps).toFixed(2))} s (${frames} checked picture${
          frames === 1 ? "" : "s"
        }) to the last one is dropped.`
      : "No cut is dropped for being close to another.";
  } else {
    minSceneTime.textContent = "Enter a number of seconds, 0 or more.";
  }
}

// The detector counts in checked pictures; the page asks for seconds.
function minSceneFrames() {
  return minSceneLen.value.trim() === ""
    ? Number.NaN
    : Math.round(Number(minSceneLen.value) * Number(analysisFps.value));
}

function makeDetectorField(definition, defaults, override) {
  const label = document.createElement("label");
  const title = document.createElement("span");
  title.textContent = definition.label;
  label.append(title);

  const input = document.createElement("input");
  input.dataset.configKey = definition.key;
  const value = getPath(override ?? defaults, definition.key) ?? getPath(defaults, definition.key);
  if (definition.type === "checkbox") {
    input.type = "checkbox";
    input.checked = Boolean(value);
    label.classList.add("checkbox-field");
  } else {
    input.type = "number";
    input.step = definition.step ?? "any";
    if (definition.optional) {
      input.dataset.optional = "true";
      input.value = value == null ? "" : String(value);
      input.placeholder = "80% of the threshold";
    } else {
      input.value = String(value);
    }
    if (definition.min !== undefined) {
      input.min = definition.min;
    }
    if (definition.max !== undefined) {
      input.max = definition.max;
    }
  }
  label.append(input);
  if (definition.hint) {
    const hint = document.createElement("small");
    hint.id = `${definition.key}-hint`;
    hint.textContent = `${definition.hint} Default: ${getPath(defaults, definition.key)}.`;
    input.setAttribute("aria-describedby", hint.id);
    label.append(hint);
  }
  return label;
}

async function renderDetectorControls({ resetCommon = false, override = null } = {}) {
  const generation = ++renderGeneration;
  currentDetectorDefaults = null;
  updateRunState();
  const defaults = await analysis.defaults(detector.value);
  if (generation !== renderGeneration) {
    return;
  }
  currentDetectorDefaults = defaults;
  detectorHint.textContent = detectorHints[detector.value];
  const [mainField, ...moreFields] = detectorFields[detector.value].map((definition) =>
    makeDetectorField(definition, defaults, override),
  );
  detectorMainFields.replaceChildren(mainField);
  detectorMoreFields.replaceChildren(...moreFields);
  if (resetCommon) {
    minSceneLen.value = String(
      override?.min_scene_len === undefined
        ? DEFAULT_MIN_SCENE_SECONDS
        : Number((override.min_scene_len / Number(analysisFps.value)).toFixed(2)),
    );
    minScenePolicy.value = override?.min_scene_len_policy ?? defaults.min_scene_len_policy;
  }
  updateMinSceneTime();
  updateRunState();
}

function readDetectorConfig() {
  if (!currentDetectorDefaults) {
    throw new Error("The settings are still loading.");
  }
  const config = structuredClone(currentDetectorDefaults);
  config.min_scene_len = minSceneFrames();
  config.min_scene_len_policy = minScenePolicy.value;

  for (const input of detectorControls.querySelectorAll("input[data-config-key]")) {
    if (
      input.type !== "checkbox" &&
      input.dataset.optional === "true" &&
      input.value.trim() === ""
    ) {
      setPath(config, input.dataset.configKey, null);
      continue;
    }
    const value =
      input.type === "checkbox"
        ? input.checked
        : input.value.trim() === ""
          ? Number.NaN
          : Number(input.value);
    if (input.type !== "checkbox" && (!Number.isFinite(value) || !input.checkValidity())) {
      const name = input.closest("label").querySelector("span").textContent;
      const range =
        input.max === "" ? `${input.min} or more` : `between ${input.min} and ${input.max}`;
      throw new Error(`“${name}” must be a number, ${range}.`);
    }
    setPath(config, input.dataset.configKey, value);
  }
  return config;
}

function samplingConfig() {
  const fps = Number(analysisFps.value);
  const dimension = Number(maxDimension.value);
  if (!Number.isFinite(fps) || fps < 0.5 || fps > 30) {
    throw new Error("“Pictures checked per second” must be between 0.5 and 30.");
  }
  if (!Number.isInteger(dimension) || dimension <= 0) {
    throw new Error("Choose a picture size.");
  }
  return { fps, dimension };
}

function settingsForRun(config, fps, dimension) {
  return {
    schema_version: 1,
    detector: config.detector,
    analysis_fps: fps,
    max_dimension: dimension,
    detector_config: structuredClone(config),
  };
}

function captureSettings() {
  const { fps, dimension } = samplingConfig();
  return settingsForRun(readDetectorConfig(), fps, dimension);
}

function scheduleSettingsSave() {
  if (!settingsHydrated || !currentDetectorDefaults) {
    return;
  }
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => {
    try {
      const settings = captureSettings();
      saveWorkbenchSettings(settings);
      if (currentRunSettings && !running) {
        status.textContent = settingsMatch(settings, currentRunSettings)
          ? "The scenes below were found with these settings."
          : "Settings changed. Press “Find cuts again” to update the scenes below.";
      }
    } catch (_error) {
      // Invalid in-progress form values should not replace the last valid settings snapshot.
    }
  }, 180);
}

async function applySettings(settings) {
  if (!settings || settings.schema_version !== 1) {
    await renderDetectorControls({ resetCommon: true });
    return;
  }
  if (detectorFields[settings.detector]) {
    detector.value = settings.detector;
  }
  if (Number.isFinite(settings.analysis_fps)) {
    analysisFps.value = String(settings.analysis_fps);
  }
  if (Number.isInteger(settings.max_dimension)) {
    maxDimension.value = String(settings.max_dimension);
  }
  const config = settings.detector_config ?? null;
  await renderDetectorControls({ resetCommon: true, override: config });
}

function abortError() {
  return new DOMException("Analysis cancelled", "AbortError");
}

function assertNotAborted(signal) {
  if (signal.aborted) {
    throw abortError();
  }
}

function rgbFromCurrentFrame(width, height) {
  context.drawImage(video, 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;
  const rgb = new Uint8Array(width * height * 3);
  for (let source = 0, target = 0; source < rgba.length; source += 4) {
    rgb[target] = rgba[source];
    rgb[target + 1] = rgba[source + 1];
    rgb[target + 2] = rgba[source + 2];
    target += 3;
  }
  return rgb;
}

function analysisDimensions(limit) {
  const scale = Math.min(1, limit / Math.max(video.videoWidth, video.videoHeight));
  return {
    width: Math.max(1, Math.round(video.videoWidth * scale)),
    height: Math.max(1, Math.round(video.videoHeight * scale)),
  };
}

function yieldToBrowser() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

function currentMediaFingerprint() {
  return mediaFingerprint(selectedFile);
}

function renderResults(output, fps) {
  currentOutput = output;
  currentResultFps = fps;
  const scenes = output.detection.scene_list.scenes;
  const checked = output.detection.stats.rows.length;
  resultSummary.textContent =
    scenes.length > 1
      ? `Checked ${checked} pictures, ${fps} per second, so a cut can be marked up to ${Number(
          (1 / fps).toFixed(2),
        )} s late.`
      : `Checked ${checked} pictures, ${fps} per second. If the video does have cuts, change the threshold or choose another detector.`;

  resultsOverview.renderBoundaryReview(output.boundary_review, fps);
  reviewWorkspace.load({ output, fps, duration: video.duration });

  if (pendingImportedSession) {
    const currentDetectorSnapshot = reviewWorkspace.sessionArtifact({
      media: null,
      settings: null,
    }).detector_snapshot;
    const restoration = reviewRestorationResult(pendingImportedSession, {
      media: currentMediaFingerprint(),
      settings: currentRunSettings,
      detector_snapshot: currentDetectorSnapshot,
    });

    if (restoration.restore) {
      reviewWorkspace.loadReviewDecisions(restoration.decisions);
      pendingImportedSession = null;
    } else {
      const reasons = {
        "media fingerprint": "this is not the same video file",
        "detector or sampling settings": "the settings have changed since",
        "detector output": "the detector gave a different result this time",
        "review session": "the session file holds no edits",
      };
      reviewStatus.textContent = `The edits from the session file were not applied: ${
        reasons[restoration.mismatch] ?? restoration.mismatch
      }.`;
    }
  }

  refreshSavedRuns();
  resultsSection.hidden = false;
  video.currentTime = 0;
  scrollIntoView(playerSection, "start");
  resultsHeading.focus({ preventScroll: true });
}

function fileStem() {
  const name = selectedFile?.name ?? "video";
  return name.replace(/\.[^.]+$/u, "") || "video";
}

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  exportStatus.textContent = `Download started: “${filename}”.`;
}

function downloadRustExport(kind) {
  if (!currentOutput) {
    return;
  }
  const stem = fileStem();
  const exports = currentOutput.exports;
  const definitions = {
    scene_list_csv: [`${stem}.scenes.csv`, exports.scene_list_csv, "text/csv"],
    scene_list_json: [`${stem}.scenes.json`, exports.scene_list_json, "application/json"],
    scene_events_ndjson: [
      `${stem}.scenes.ndjson`,
      exports.scene_events_ndjson,
      "application/x-ndjson",
    ],
    stats_csv: [`${stem}.stats.csv`, exports.stats_csv, "text/csv"],
    scene_list_html: [`${stem}.scenes.html`, exports.scene_list_html, "text/html"],
    detection_json: [
      `${stem}.detection.json`,
      JSON.stringify(
        { detection: currentOutput.detection, presented_samples: currentOutput.presented_samples },
        null,
        2,
      ),
      "application/json",
    ],
    boundary_review_csv: exports.boundary_review_csv
      ? [`${stem}.boundaries.csv`, exports.boundary_review_csv, "text/csv"]
      : null,
    boundary_review_json: exports.boundary_review_json
      ? [`${stem}.boundaries.json`, exports.boundary_review_json, "application/json"]
      : null,
  };
  const definition = definitions[kind];
  if (definition) {
    downloadText(...definition);
  }
}

function downloadWorkbenchExport(kind) {
  if (!currentOutput || !currentRunSettings) {
    return;
  }
  const stem = fileStem();
  if (kind === "review_json") {
    downloadText(
      `${stem}.reviewed-scenes.json`,
      JSON.stringify(reviewWorkspace.reviewArtifact(), null, 2),
      "application/json",
    );
  } else if (kind === "review_csv") {
    downloadText(`${stem}.reviewed-scenes.csv`, reviewWorkspace.reviewedCsv(), "text/csv");
  } else if (kind === "session_json") {
    downloadText(
      `${stem}.scenedetect-session.json`,
      JSON.stringify(
        reviewWorkspace.sessionArtifact({
          media: currentMediaFingerprint(),
          settings: currentRunSettings,
        }),
        null,
        2,
      ),
      "application/json",
    );
  }
}

function refreshSavedRuns() {
  const previousValue = compareRun.value;
  const fingerprint = currentMediaFingerprint();
  const snapshots = listRunSnapshots().filter((entry) =>
    fingerprintsMatch(entry.media, fingerprint),
  );
  compareRun.replaceChildren(
    new Option(snapshots.length ? "Nothing" : "Nothing kept for this video yet", ""),
  );
  for (const snapshot of snapshots) {
    compareRun.append(new Option(snapshot.label, snapshot.id));
  }
  if (snapshots.some((snapshot) => snapshot.id === previousValue)) {
    compareRun.value = previousValue;
  }
}

function progressLabel(done, total, mediaTime, elapsed) {
  const percent = Math.floor((done / total) * 100);
  const secondsLeft = Math.ceil(((elapsed / done) * (total - done)) / 1000);
  const left =
    elapsed < 1500 || done === total
      ? ""
      : secondsLeft < 60
        ? ` · about ${secondsLeft} s left`
        : ` · about ${Math.ceil(secondsLeft / 60)} min left`;
  return `${percent}% · at ${formatClock(mediaTime)} of ${formatClock(video.duration)}${left}`;
}

async function runAnalysis() {
  if (!videoReady || !workerReady) {
    return;
  }

  const { fps, dimension } = samplingConfig();
  const config = readDetectorConfig();
  const runSettings = settingsForRun(config, fps, dimension);
  if (!Number.isInteger(config.min_scene_len) || config.min_scene_len < 0) {
    throw new Error("“Shortest scene” must be a number of seconds, 0 or more.");
  }

  const sampleCount = Math.max(1, Math.ceil(video.duration * fps));
  if (sampleCount > MAX_SAMPLES) {
    throw new Error(
      `With these settings ${sampleCount.toLocaleString("en")} pictures would be checked; the limit is ${MAX_SAMPLES.toLocaleString("en")}. Lower “Pictures checked per second”.`,
    );
  }

  const { width, height } = analysisDimensions(dimension);
  canvas.width = width;
  canvas.height = height;
  video.pause();

  activeAbortController = new AbortController();
  const { signal } = activeAbortController;
  let sessionStarted = false;
  let lastPresentedMediaTime = Number.NEGATIVE_INFINITY;
  running = true;
  clearResults();
  progress.max = sampleCount;
  progress.value = 0;
  progressText.textContent = "";
  status.textContent = "Looking for cuts. The player steps through the video while this runs.";
  updateRunState();
  scrollIntoView(progress.parentElement, "nearest");
  const startedAt = performance.now();

  try {
    await analysis.start(config, fps);
    sessionStarted = true;
    for (let index = 0; index < sampleCount; index += 1) {
      assertNotAborted(signal);
      const targetTime = Math.min(index / fps, Math.max(0, video.duration - 0.001));
      const presentedFrame = await seekPresentedVideoFrame(video, targetTime, signal);
      if (presentedFrame.mediaTime + Number.EPSILON < lastPresentedMediaTime) {
        throw new Error(
          `The browser showed the pictures of this video out of order (${presentedFrame.mediaTime.toFixed(3)} s after ${lastPresentedMediaTime.toFixed(3)} s), so the cuts cannot be placed.`,
        );
      }
      lastPresentedMediaTime = Math.max(lastPresentedMediaTime, presentedFrame.mediaTime);
      const rgb = rgbFromCurrentFrame(width, height);
      await analysis.pushFrame(index, width, height, presentedFrame.mediaTime, rgb);
      progress.value = index + 1;
      progressText.textContent = progressLabel(
        index + 1,
        sampleCount,
        presentedFrame.mediaTime,
        performance.now() - startedAt,
      );
      if (index % 8 === 0) {
        await yieldToBrowser();
      }
    }

    const output = await analysis.finish();
    sessionStarted = false;
    currentRunSettings = runSettings;
    renderResults(output, fps);
    saveWorkbenchSettings(runSettings);
    const scenes = output.detection.scene_list.scenes.length;
    status.textContent = `Done: ${scenes} scene${scenes === 1 ? "" : "s"}. The result is below.`;
  } catch (error) {
    if (sessionStarted) {
      try {
        await analysis.drop();
      } catch (_dropError) {
        // The worker may already have dropped the session while reporting an error.
      }
    }
    if (error?.name === "AbortError") {
      status.textContent = "Stopped. Press “Find cuts” to start again from the beginning.";
    } else {
      throw error;
    }
  } finally {
    running = false;
    activeAbortController = null;
    updateRunState();
  }
}

function formatSize(bytes) {
  return bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} kB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function showVideoProblem(message) {
  videoReady = false;
  playerSection.hidden = true;
  videoMeta.classList.add("problem");
  videoMeta.textContent = message;
  if (workerReady) {
    status.textContent = "Choose another video to continue.";
  }
  updateRunState();
}

// Loads a video into the player and resolves to true once its first picture is on screen.
async function selectVideo(file) {
  const generation = ++selectionGeneration;
  clearResults();
  selectedFile = file ?? null;
  videoReady = false;
  videoMeta.classList.remove("problem");
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  refreshSavedRuns();
  if (!file) {
    video.removeAttribute("src");
    playerSection.hidden = true;
    videoMeta.textContent = "No video selected.";
    updateRunState();
    return false;
  }

  objectUrl = URL.createObjectURL(file);
  playerSection.hidden = false;
  videoMeta.textContent = `Opening ${file.name}…`;
  updateRunState();
  const firstFrame = waitForFirstVideoFrame(video);
  video.src = objectUrl;
  video.load();
  try {
    await firstFrame;
  } catch (_error) {
    if (generation === selectionGeneration) {
      showVideoProblem(
        `This browser cannot play “${file.name}”. MP4 with H.264 and WebM work in most browsers. Convert the file, or use the command-line tool.`,
      );
    }
    return false;
  }
  if (generation !== selectionGeneration) {
    return false;
  }
  if (!video.videoWidth || !video.videoHeight) {
    showVideoProblem(
      `“${file.name}” has no pictures this browser can show. It may be a sound file, or use a video format the browser does not know.`,
    );
    return false;
  }
  if (!Number.isFinite(video.duration) || video.duration <= 0) {
    showVideoProblem(
      `“${file.name}” does not say how long it is, so it cannot be checked here. Saving it again with a video editor usually fixes that.`,
    );
    return false;
  }
  videoReady = true;
  videoMeta.textContent = `${file.name} · ${formatClock(video.duration)} · ${video.videoWidth}×${
    video.videoHeight
  } · ${formatSize(file.size)}`;
  if (workerReady) {
    status.textContent = "Ready. Press “Find cuts”.";
  }
  updateRunState();
  return true;
}

function reportFailure(error) {
  status.textContent = `This did not work: ${error.message}`;
  console.error(error);
}

videoFile.addEventListener("change", () => void selectVideo(videoFile.files?.[0]));

useSampleButton.addEventListener("click", async () => {
  useSampleButton.disabled = true;
  try {
    const response = await fetch(SAMPLE_CLIP_URL);
    if (!response.ok) {
      throw new Error(`the server answered ${response.status}`);
    }
    const blob = await response.blob();
    videoFile.value = "";
    // A fixed date lets a kept result or session file recognise the clip on the next visit.
    const file = new File([blob], "sample-clip.webm", { type: "video/webm", lastModified: 0 });
    if (await selectVideo(file)) {
      await runAnalysis();
    }
  } catch (error) {
    reportFailure(error);
  } finally {
    updateRunState();
  }
});

resetSettingsButton.addEventListener("click", () => {
  detector.value = "content";
  analysisFps.value = String(DEFAULT_ANALYSIS_FPS);
  maxDimension.value = String(DEFAULT_MAX_DIMENSION);
  renderDetectorControls({ resetCommon: true }).then(scheduleSettingsSave).catch(reportFailure);
});

detector.addEventListener("change", () => {
  renderDetectorControls({ resetCommon: false }).then(scheduleSettingsSave).catch(reportFailure);
});

for (const element of [analysisFps, maxDimension, minSceneLen, minScenePolicy]) {
  element.addEventListener("input", () => {
    updateMinSceneTime();
    scheduleSettingsSave();
  });
  element.addEventListener("change", scheduleSettingsSave);
}

detectorControls.addEventListener("input", scheduleSettingsSave);
detectorControls.addEventListener("change", scheduleSettingsSave);

runButton.addEventListener("click", () => {
  runAnalysis().catch(reportFailure);
});

cancelButton.addEventListener("click", () => activeAbortController?.abort());

for (const exportRow of document.querySelectorAll(".export-row")) {
  exportRow.addEventListener("click", (event) => {
    const rustButton = event.target.closest("button[data-export]");
    if (rustButton) {
      downloadRustExport(rustButton.dataset.export);
      return;
    }
    const workbenchButton = event.target.closest("button[data-workbench-export]");
    if (workbenchButton) {
      downloadWorkbenchExport(workbenchButton.dataset.workbenchExport);
    }
  });
}

document.querySelector(".review-actions").addEventListener("click", (event) => {
  const action = event.target.closest("button[data-review-action]")?.dataset.reviewAction;
  if (action === "previous-cut") {
    reviewWorkspace.seekCut(-1);
  } else if (action === "next-cut") {
    reviewWorkspace.seekCut(1);
  } else if (action === "accept") {
    reviewWorkspace.acceptSelectedBoundary();
  } else if (action === "reject") {
    reviewWorkspace.rejectSelectedBoundary();
  } else if (action === "add-cut") {
    reviewWorkspace.addCutAtPlayhead();
  } else if (action === "merge-previous") {
    reviewWorkspace.mergeSelectedWithPrevious();
  } else if (action === "merge-next") {
    reviewWorkspace.mergeSelectedWithNext();
  } else if (action === "reset") {
    reviewWorkspace.resetReview();
  }
});

boundaryRows.addEventListener("click", (event) => {
  const boundaryButton = event.target.closest("button[data-boundary-frame]");
  if (!boundaryButton || !currentResultFps || !Number.isFinite(video.duration)) {
    return;
  }
  const sample = Number(boundaryButton.dataset.boundaryFrame);
  if (!Number.isFinite(sample)) {
    return;
  }
  // Selecting it on the timeline also shows the pictures before and after.
  reviewWorkspace.selectBoundary(sample);
  scrollIntoView(playerSection, "start");
});

saveRunButton.addEventListener("click", () => {
  if (!currentOutput || !currentRunSettings) {
    return;
  }
  const id = globalThis.crypto?.randomUUID?.() ?? `run-${Date.now()}`;
  const snapshot = reviewWorkspace.snapshot({
    id,
    label: `${detector.selectedOptions[0].textContent.split(":")[0]}, threshold ${
      currentRunSettings.detector_config.threshold
    }, ${new Date().toLocaleString()}`,
    media: currentMediaFingerprint(),
    settings: currentRunSettings,
  });
  saveRunSnapshot(snapshot);
  refreshSavedRuns();
  compareStatus.textContent = "Result kept in this browser. Now change the settings and find cuts again.";
});

compareRun.addEventListener("change", () => {
  const snapshot = listRunSnapshots().find((entry) => entry.id === compareRun.value) ?? null;
  reviewWorkspace.compareWith(snapshot);
});

importSessionButton.addEventListener("click", () => importSessionFile.click());
importSessionFile.addEventListener("change", async () => {
  const file = importSessionFile.files?.[0];
  importSessionFile.value = "";
  if (!file) {
    return;
  }
  try {
    const imported = JSON.parse(await file.text());
    if (
      imported.schema_version !== 1 ||
      !imported.settings ||
      !imported.detector_snapshot ||
      !Array.isArray(imported.review?.decisions)
    ) {
      throw new Error("it was not saved by this page, or it is incomplete");
    }
    await applySettings(imported.settings);
    saveWorkbenchSettings(captureSettings());
    clearResults();
    updateRunState();
    pendingImportedSession = imported;
    const name = imported.media?.name;
    status.textContent = `Session opened. Choose ${
      name ? `“${name}”` : "the same video"
    } and press “Find cuts” without changing the settings; your edits then come back.`;
  } catch (error) {
    status.textContent = `This session file could not be opened: ${
      error instanceof SyntaxError ? "it is not a JSON file" : error.message
    }.`;
  }
});

window.addEventListener("beforeunload", () => {
  analysis.close();
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
  }
});

async function initialize() {
  try {
    const ready = await analysis.ready();
    workerReady = ready?.abi === 2;
    if (!workerReady) {
      throw new Error(`unsupported detector version ${ready?.abi ?? "unknown"}`);
    }
    await applySettings(loadWorkbenchSettings());
    settingsHydrated = true;
    status.textContent = videoReady
      ? "Ready. Press “Find cuts”."
      : "Choose a video, or try the sample clip.";
  } catch (error) {
    status.textContent = `The detector could not be loaded, so this page cannot find cuts right now. Reload the page to try again. (${error.message})`;
    console.error(error);
  } finally {
    updateMinSceneTime();
    updateRunState();
  }
}

void initialize();
