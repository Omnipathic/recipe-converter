// ============================================================
// RECIPE CONVERTER UI CONTROLLER
// Connects index.html to the pure conversion functions in engine.js
// ============================================================

// State
let activeView = "converter"; // "converter" | "builder"
let sourceFormat = "smoothie";
let targetFormat = "interpolini";
let currentRecipe = createDefaultRecipe();
let lastDetectedFormat = null;

// DOM references
const sourceSelect = document.querySelector("#source-format");
const targetSelect = document.querySelector("#target-format");
const sourceUnit = document.querySelector("#source-unit");
const swapBtn = document.querySelector("#swap-btn");
const detectBadge = document.querySelector("#detect-badge");
const detectStatus = document.querySelector("#detect-status");

const tabButtons = document.querySelectorAll(".tab-btn");
const converterPane = document.querySelector("#converter-pane");
const builderPane = document.querySelector("#builder-pane");

const input = document.querySelector("#input");
const output = document.querySelector("#output");
const sourcePaneLabel = document.querySelector("#source-pane-label");
const targetPaneLabel = document.querySelector("#target-pane-label");

const convertBtn = document.querySelector("#convert");
const sampleBtn = document.querySelector("#sample-btn");
const clearBtn = document.querySelector("#clear-btn");
const copyBtn = document.querySelector("#copy-btn");
const downloadBtn = document.querySelector("#download-btn");
const uploadBtn = document.querySelector("#upload-btn");
const fileInput = document.querySelector("#file-input");
const dropZone = document.querySelector("#drop-zone");
const resetGuiBtn = document.querySelector("#reset-gui-btn");

const inputStats = document.querySelector("#input-stats");
const sectionStats = document.querySelector("#section-stats");
const outputStatus = document.querySelector("#output-status");
const outputFilename = document.querySelector("#output-filename");
const compatBox = document.querySelector("#compat-box");
const compatList = document.querySelector("#compat-list");

const guiFields = document.querySelectorAll("[data-field]");
const guiReadouts = document.querySelectorAll("[data-readout]");
const presetButtons = document.querySelectorAll(".preset-chip");

// ============================================================
// PATH HELPERS (Reads/writes nested recipe keys like "blending.fps")
// ============================================================
function getByPath(obj, path) {
    return path.split(".").reduce((acc, part) => (acc ? acc[part] : undefined), obj);
}

function setByPath(obj, path, value) {
    const parts = path.split(".");
    let cursor = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        cursor = cursor[parts[i]];
    }
    cursor[parts[parts.length - 1]] = value;
}

// ============================================================
// UI LABELS, THEME ACCENT & COMPATIBILITY NOTES
// ============================================================
function updateFormatChrome() {
    const src = FORMATS[sourceFormat];
    const dst = FORMATS[targetFormat];

    document.body.dataset.target = targetFormat;
    sourceSelect.value = sourceFormat;
    targetSelect.value = targetFormat;

    sourcePaneLabel.textContent = `${src.name.toUpperCase()} INPUT (${src.ext.toUpperCase()})`;
    targetPaneLabel.textContent = `${dst.name.toUpperCase()} OUTPUT (${dst.ext.toUpperCase()})`;
    downloadBtn.textContent = `Download ${dst.ext}`;
    outputFilename.textContent = dst.filename;

    // Dim "FROM" selector when in Visual Builder mode
    sourceUnit.classList.toggle("dimmed", activeView === "builder");
    swapBtn.disabled = activeView === "builder";
}

function updateInputStats() {
    const text = input.value;
    const lines = text.trim() === "" ? 0 : text.split("\n").length;
    const sections = Object.keys(parseRawConfig(text)).length;
    inputStats.textContent = `${lines} ${lines === 1 ? "line" : "lines"}`;
    sectionStats.textContent = `${sections} ${sections === 1 ? "section" : "sections"} detected`;
}

function updateOutputStatus(message, isReady) {
    outputStatus.textContent = message;
    outputStatus.classList.toggle("ready", isReady);
}

function renderCompatibilityNotes(recipe, srcFmt, dstFmt) {
    const notes = getCompatibilityNotes(recipe, srcFmt, dstFmt);
    compatList.innerHTML = "";

    if (notes.length === 0) {
        compatBox.hidden = true;
        return;
    }

    for (const note of notes) {
        const li = document.createElement("li");
        li.textContent = note.text;
        li.className = note.level === "info" ? "compat-info" : "compat-warn";
        compatList.append(li);
    }

    compatBox.hidden = false;
}

// ============================================================
// VISUAL BUILDER TWO-WAY SYNC
// ============================================================
function syncRecipeToGui() {
    for (const el of guiFields) {
        const path = el.dataset.field;
        const val = getByPath(currentRecipe, path);

        if (el.type === "checkbox") {
            el.checked = Boolean(val);
        } else if (val !== undefined && val !== null) {
            el.value = String(val);
        }
    }

    for (const readout of guiReadouts) {
        const path = readout.dataset.readout;
        const val = getByPath(currentRecipe, path);
        readout.textContent = typeof val === "number" ? Number(val.toFixed(2)) : val;
    }
}

function readGuiField(el) {
    const path = el.dataset.field;
    let value;

    if (el.type === "checkbox") {
        value = el.checked;
    } else if (el.type === "number" || el.type === "range") {
        value = Number(el.value);
    } else {
        value = el.value.trim();
    }

    setByPath(currentRecipe, path, value);

    // Keep linked canonical properties tidy
    if (path === "rife.model") {
        currentRecipe.preInterp.model = value;
    }
    if (path === "color.lutPath") {
        currentRecipe.color.lutEnabled = value !== "";
    }

    // Update any matching range readout
    const matchingReadout = document.querySelector(`[data-readout="${path}"]`);
    if (matchingReadout) {
        matchingReadout.textContent = typeof value === "number" ? Number(value.toFixed(2)) : value;
    }
}

// ============================================================
// CORE CONVERSION FLOWS
// ============================================================
function exportCurrentRecipe(statusLabel, srcFmtForNotes) {
    const serialized = serializeRecipe(currentRecipe, targetFormat);
    output.value = serialized;
    updateOutputStatus(statusLabel, true);
    renderCompatibilityNotes(currentRecipe, srcFmtForNotes, targetFormat);
}

function convertFromText({ allowAutoDetect = true } = {}) {
    const text = input.value.trim();
    updateInputStats();

    if (!text) {
        output.value = "";
        detectBadge.hidden = true;
        detectStatus.textContent = "DRAG & DROP .INI / .CFG SUPPORTED";
        updateOutputStatus("WAITING FOR INPUT", false);
        compatBox.hidden = true;
        return;
    }

    if (allowAutoDetect) {
        const detected = detectFormat(text);
        if (detected.format) {
            sourceFormat = detected.format;
            lastDetectedFormat = detected.format;
            detectBadge.hidden = false;
            detectStatus.textContent = `${detected.reason.toUpperCase()} (${FORMATS[detected.format].ext.toUpperCase()})`;
            updateFormatChrome();
        } else {
            detectBadge.hidden = true;
            detectStatus.textContent = "MANUAL FORMAT MODE";
        }
    }

    currentRecipe = parseToRecipe(text, sourceFormat);
    syncRecipeToGui();
    exportCurrentRecipe(
        `${FORMATS[sourceFormat].name.toUpperCase()} → ${FORMATS[targetFormat].name.toUpperCase()} ✓`,
        sourceFormat
    );
}

// ============================================================
// VIEW SWITCHING (Text Converter <-> Universal Visual Builder)
// ============================================================
function switchView(view) {
    activeView = view;

    for (const btn of tabButtons) {
        const isActive = btn.dataset.view === view;
        btn.classList.toggle("active", isActive);
        btn.setAttribute("aria-selected", String(isActive));
    }

    converterPane.hidden = view !== "converter";
    builderPane.hidden = view !== "builder";
    updateFormatChrome();

    if (view === "builder") {
        syncRecipeToGui();
        exportCurrentRecipe(`VISUAL BUILDER → ${FORMATS[targetFormat].name.toUpperCase()} ✓`, null);
    } else if (input.value.trim()) {
        convertFromText({ allowAutoDetect: false });
    }
}

for (const btn of tabButtons) {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
}

// ============================================================
// FORMAT SELECTORS, SWAP & LIVE TEXT INPUT
// ============================================================
sourceSelect.addEventListener("change", () => {
    sourceFormat = sourceSelect.value;
    detectBadge.hidden = true;
    detectStatus.textContent = `MANUAL SOURCE: ${FORMATS[sourceFormat].name.toUpperCase()}`;
    updateFormatChrome();
    if (input.value.trim()) {
        convertFromText({ allowAutoDetect: false });
    }
});

targetSelect.addEventListener("change", () => {
    targetFormat = targetSelect.value;
    updateFormatChrome();

    if (activeView === "builder") {
        exportCurrentRecipe(`VISUAL BUILDER → ${FORMATS[targetFormat].name.toUpperCase()} ✓`, null);
    } else if (input.value.trim()) {
        convertFromText({ allowAutoDetect: false });
    }
});

swapBtn.addEventListener("click", () => {
    if (activeView === "builder") return;

    const prevSource = sourceFormat;
    sourceFormat = targetFormat;
    targetFormat = prevSource;
    detectBadge.hidden = true;
    updateFormatChrome();

    // If output has a converted config, feed it into input so you can chain/round-trip!
    if (output.value.trim()) {
        input.value = output.value;
        convertFromText({ allowAutoDetect: false });
    } else if (input.value.trim()) {
        convertFromText({ allowAutoDetect: false });
    }
});

input.addEventListener("input", () => {
    convertFromText({ allowAutoDetect: true });
});

convertBtn.addEventListener("click", () => {
    if (activeView === "builder") {
        exportCurrentRecipe(`VISUAL BUILDER → ${FORMATS[targetFormat].name.toUpperCase()} ✓`, null);
    } else {
        convertFromText({ allowAutoDetect: false });
    }
});

// ============================================================
// VISUAL BUILDER EVENTS
// ============================================================
for (const el of guiFields) {
    const eventName = el.type === "checkbox" || el.tagName === "SELECT" ? "change" : "input";
    el.addEventListener(eventName, () => {
        readGuiField(el);
        exportCurrentRecipe(`VISUAL BUILDER → ${FORMATS[targetFormat].name.toUpperCase()} ✓`, null);
    });
}

resetGuiBtn.addEventListener("click", () => {
    currentRecipe = createDefaultRecipe();
    syncRecipeToGui();
    exportCurrentRecipe(`DEFAULTS → ${FORMATS[targetFormat].name.toUpperCase()} ✓`, null);
});

// ============================================================
// PRESETS & SAMPLES
// ============================================================
for (const chip of presetButtons) {
    chip.addEventListener("click", () => {
        const preset = PRESETS[chip.dataset.preset];
        if (!preset) return;

        currentRecipe = preset.build();
        syncRecipeToGui();

        if (activeView === "converter") {
            // Also populate the left input in the active source format for clarity
            input.value = serializeRecipe(currentRecipe, sourceFormat);
            updateInputStats();
            detectBadge.hidden = true;
            detectStatus.textContent = `PRESET LOADED: ${preset.label.toUpperCase()}`;
        }

        exportCurrentRecipe(`PRESET "${preset.label.toUpperCase()}" → ${FORMATS[targetFormat].name.toUpperCase()} ✓`, null);
    });
}

sampleBtn.addEventListener("click", () => {
    if (activeView === "builder") {
        currentRecipe = PRESETS.heavyMontage.build();
        syncRecipeToGui();
        exportCurrentRecipe(`SAMPLE → ${FORMATS[targetFormat].name.toUpperCase()} ✓`, null);
        return;
    }

    input.value = SAMPLES[sourceFormat] || SAMPLES.smoothie;
    convertFromText({ allowAutoDetect: true });
});

// ============================================================
// FILE UPLOAD & DRAG-AND-DROP (.ini / .cfg)
// ============================================================
async function loadRecipeFile(file) {
    if (!file) return;
    const text = await file.text();
    input.value = text;

    // Switch to converter tab if user drops/uploads while in builder
    if (activeView !== "converter") {
        switchView("converter");
    }

    convertFromText({ allowAutoDetect: true });
    detectStatus.textContent = `LOADED ${file.name.toUpperCase()}`;
}

uploadBtn.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", () => {
    const file = fileInput.files[0];
    if (file) {
        loadRecipeFile(file);
        fileInput.value = "";
    }
});

dropZone.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropZone.classList.add("dragging");
});

dropZone.addEventListener("dragleave", (event) => {
    if (!dropZone.contains(event.relatedTarget)) {
        dropZone.classList.remove("dragging");
    }
});

dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    dropZone.classList.remove("dragging");
    const file = event.dataTransfer.files[0];
    if (file) {
        loadRecipeFile(file);
    }
});

// ============================================================
// CLEAR, COPY & SMART DOWNLOAD (.ini / .cfg)
// ============================================================
clearBtn.addEventListener("click", () => {
    input.value = "";
    output.value = "";
    detectBadge.hidden = true;
    detectStatus.textContent = "DRAG & DROP .INI / .CFG SUPPORTED";
    compatBox.hidden = true;
    updateInputStats();
    updateOutputStatus("WAITING FOR INPUT", false);
    input.focus();
});

copyBtn.addEventListener("click", async () => {
    if (!output.value) return;
    await navigator.clipboard.writeText(output.value);
    copyBtn.textContent = "Copied!";
    copyBtn.classList.add("copied");
    setTimeout(() => {
        copyBtn.textContent = "Copy";
        copyBtn.classList.remove("copied");
    }, 1500);
});

downloadBtn.addEventListener("click", () => {
    if (!output.value) return;
    const dst = FORMATS[targetFormat];
    const blob = new Blob([output.value], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = dst.filename;
    link.click();
    URL.revokeObjectURL(url);
});

// ============================================================
// DISPLAY & THEME STUDIO (6 Design Systems + Layout Controls)
// ============================================================
const themeStylesheet = document.querySelector("#theme-stylesheet");
const displayToggle = document.querySelector("#display-toggle");
const displayDrawer = document.querySelector("#display-drawer");
const activeThemeTag = document.querySelector("#active-theme-tag");
const resetDisplayBtn = document.querySelector("#reset-display-btn");
const themeCards = document.querySelectorAll(".theme-card");
const segGroups = document.querySelectorAll(".seg-control");

const THEME_LABELS = {
    wallhack: "WALLHACK",
    swiss: "SWISS STUDIO",
    linear: "PRECISION",
    nothing: "NOTHING DOT",
    terminal: "CRT AMBER",
    hideous: "UGLY 💀",
};

const DEFAULT_DISPLAY_PREFS = {
    theme: "wallhack",
    layout: "split",
    density: "balanced",
    codeSize: "md",
    wrap: "on",
};

function loadDisplayPrefs() {
    try {
        const raw = localStorage.getItem("recipe-display-prefs");
        if (!raw) return { ...DEFAULT_DISPLAY_PREFS };
        return { ...DEFAULT_DISPLAY_PREFS, ...JSON.parse(raw) };
    } catch {
        return { ...DEFAULT_DISPLAY_PREFS };
    }
}

let displayPrefs = loadDisplayPrefs();

function saveDisplayPrefs() {
    try {
        localStorage.setItem("recipe-display-prefs", JSON.stringify(displayPrefs));
    } catch {
        // Ignore storage errors in restricted private browsing modes
    }
}

function applyDisplayPrefs() {
    const isHideous = displayPrefs.theme === "hideous";
    themeStylesheet.href = isHideous ? "hideous.css" : "style.css";

    document.body.dataset.theme = isHideous ? "wallhack" : displayPrefs.theme;
    document.body.dataset.layout = displayPrefs.layout;
    document.body.dataset.density = displayPrefs.density;
    document.body.dataset.codeSize = displayPrefs.codeSize;
    document.body.dataset.wrap = displayPrefs.wrap;

    activeThemeTag.textContent = THEME_LABELS[displayPrefs.theme] || "WALLHACK";

    for (const card of themeCards) {
        const active = card.dataset.themePick === displayPrefs.theme;
        card.classList.toggle("active", active);
        card.setAttribute("aria-pressed", String(active));
    }

    for (const group of segGroups) {
        const key = group.dataset.optGroup;
        const currentVal = displayPrefs[key];
        for (const btn of group.querySelectorAll(".seg-btn")) {
            btn.classList.toggle("active", btn.dataset.optVal === currentVal);
        }
    }
}

displayToggle.addEventListener("click", () => {
    const willOpen = displayDrawer.hidden;
    displayDrawer.hidden = !willOpen;
    displayToggle.setAttribute("aria-expanded", String(willOpen));
});

for (const card of themeCards) {
    card.addEventListener("click", () => {
        displayPrefs.theme = card.dataset.themePick;
        saveDisplayPrefs();
        applyDisplayPrefs();
    });
}

for (const group of segGroups) {
    const key = group.dataset.optGroup;
    for (const btn of group.querySelectorAll(".seg-btn")) {
        btn.addEventListener("click", () => {
            displayPrefs[key] = btn.dataset.optVal;
            saveDisplayPrefs();
            applyDisplayPrefs();
        });
    }
}

resetDisplayBtn.addEventListener("click", () => {
    displayPrefs = { ...DEFAULT_DISPLAY_PREFS };
    saveDisplayPrefs();
    applyDisplayPrefs();
});

// Initial setup
applyDisplayPrefs();
syncRecipeToGui();
updateFormatChrome();
updateInputStats();
