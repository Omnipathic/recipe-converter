const langs = ["smoothie", "blur"];
let langIndex = 0;

const input = document.querySelector("#input");
const output = document.querySelector("#output");

const convert = document.querySelector("#convert");
const convertLang = document.querySelector("#convert-lang");
const activeLang = document.querySelector("#active-lang");

function changeLang() {
    langIndex = (langIndex + 1) % langs.length;
    const active = langs[langIndex];
    activeLang.textContent = `Active Language: ${active}`;
    document.body.dataset.lang = active;
}

function parseConfig(text) {
    const result = {};
    let currentSection = "";
    
    for (const rawLine of text.split("\n")) {
        const line = rawLine.trim();

        if (line === "" || line.startsWith("#")) {
            continue;
        }

        // Smoothie-style section header: [interpolation]
        if (line.startsWith("[") && line.endsWith("]")) {
            const header = line.slice(1, -1).trim().toLowerCase();
            // Skip Blur's top version banner like "[blur v2.42]"
            if (!header.startsWith("blur v")) {
                currentSection = header;
                result[currentSection] = {};
            }
            continue;
        }

        // f0e/blur-style section header: "- interpolation"
        if (line.startsWith("- ") && !line.includes(":")) {
            currentSection = line.slice(2).trim().toLowerCase();
            result[currentSection] = {};
            continue;
        }

        const colonIndex = line.indexOf(":");
        if (colonIndex !== -1 && currentSection !== "") {
            const key = line.slice(0, colonIndex).trim().toLowerCase();
            const value = line.slice(colonIndex + 1).trim();
            result[currentSection][key] = value;
        }
    }

    return result;
}

function getValue(config, section, key, fallback) {
    if (config[section] && config[section][key] !== undefined && config[section][key] !== "") {
        return config[section][key];
    }

    return fallback;
}

// Try multiple [section, key] pairs in order (useful for supporting Blur v1 + v2 configs!)
function getFirst(config, lookups, fallback) {
    for (const [section, key] of lookups) {
        if (config[section] && config[section][key] !== undefined && config[section][key] !== "") {
            return config[section][key];
        }
    }
    return fallback;
}

// Convert Blur's true/false booleans into Interpolini's yes/no
function toYesNo(value, fallback = "no") {
    if (value === undefined || value === null || value === "") return fallback;
    const normalized = String(value).trim().toLowerCase();
    if (normalized === "true" || normalized === "yes" || normalized === "1") return "yes";
    if (normalized === "false" || normalized === "no" || normalized === "0") return "no";
    return fallback;
}

function convertFromSmoothie(text) {
    const s = parseConfig(text);

    const dedupThreshold = Number(getValue(s, "miscellaneous", "deduplication_threshold", "0"));
    const dedupEnabled = dedupThreshold > 0 ? "yes" : "no";

    const rawContainer = getValue(s, "output", "container", ".mp4");
    const container = rawContainer.replace(/^\./, "").toLowerCase();

    const lutEnabled = getValue(s, "lut", "enable", "no").toLowerCase();
    const lutPath = lutEnabled === "yes" ? getValue(s, "lut", "path", "") : "";

    return `[dedup]
enabled: ${dedupEnabled}
repeats: 100

[pre-interpolation]
enabled: ${getValue(s, "pre-interp", "enabled", "no")}
fps: ${getValue(s, "pre-interp", "fps", "2x")}

[interpolation]
enabled: ${getValue(s, "interpolation", "enabled", "yes")}
engine: ${getValue(s, "interpolation", "engine", "svp")}
fps: ${getValue(s, "interpolation", "fps", "2x")}
speed: ${getValue(s, "interpolation", "speed", "medium")}
tuning: ${getValue(s, "interpolation", "tuning", "weak")}
algorithm: ${getValue(s, "interpolation", "algorithm", "13")}
half size: yes
fast mode: no

[rife]
backend: vulkan
model: rife-v4.6

[mask]
enabled: ${getValue(s, "mask", "enabled", "no")}
method: image
peel limit: 6
limit: 4.5
edge: 5
tolerance: 30
image: ${getValue(s, "artifact masking", "folder path", "")}/${getValue(s, "artifact masking", "file name", "")}
soft edge: 0

[blending]
enabled: ${getValue(s, "frame blending", "enabled", "yes")}
fps: ${getValue(s, "frame blending", "fps", "60")}
intensity: ${getValue(s, "frame blending", "intensity", "1.0")}
gamma: 1
weighting: ${getValue(s, "frame blending", "weighting", "gaussian_sym")}

[color]
enabled: ${getValue(s, "color grading", "enabled", "no")}
brightness: ${getValue(s, "color grading", "brightness", "1")}
contrast: ${getValue(s, "color grading", "contrast", "1.0")}
saturation: ${getValue(s, "color grading", "saturation", "1.0")}
hue: ${getValue(s, "color grading", "hue", "0")}
lut: ${lutPath}

[upscale]
enabled: no
resolution: 1440p
method: nearest

[output]
codec: h264
encoder: hardware
target: quality
quality: 15
size: 10
effort: fast
container: ${container}
audio: mix
options: `;
}

function convertFromBlur(text) {
    const b = parseConfig(text);

    // Dedup (Blur v2 uses "- deduplication", Blur v1 uses "- advanced rendering")
    const dedupEnabled = toYesNo(
        getFirst(b, [
            ["deduplication", "deduplicate"],
            ["advanced rendering", "deduplicate"],
        ], "false"),
        "no"
    );

    // Pre-interpolation (Blur v2)
    const preInterpEnabled = toYesNo(getValue(b, "pre-interpolation", "pre-interpolate", "false"), "no");
    const preInterpFps = getValue(b, "pre-interpolation", "pre-interpolated fps", "2x");

    // Interpolation
    const interpEnabled = toYesNo(getValue(b, "interpolation", "interpolate", "true"), "yes");
    const rawEngine = getFirst(b, [
        ["interpolation", "interpolation method"],
        ["advanced interpolation", "interpolation program (svp/rife/rife-ncnn)"],
    ], "svp").toLowerCase();
    const engine = rawEngine.startsWith("rife") ? "rife" : rawEngine;
    const interpFps = getValue(b, "interpolation", "interpolated fps", "600");
    const interpSpeed = getFirst(b, [
        ["advanced interpolation", "interpolation speed"],
        ["advanced interpolation", "svp interpolation speed"],
    ], "medium");
    const interpTuning = getFirst(b, [
        ["advanced interpolation", "svp interpolation preset"],
        ["advanced interpolation", "interpolation tuning"],
    ], "weak");
    const interpAlgorithm = getFirst(b, [
        ["advanced interpolation", "svp interpolation algorithm"],
        ["advanced interpolation", "interpolation algorithm"],
    ], "13");

    // Blending (Blur's "- blur" section)
    const blendEnabled = toYesNo(getValue(b, "blur", "blur", "true"), "yes");
    const blendFps = getValue(b, "blur", "blur output fps", "60");
    const blendIntensity = getValue(b, "blur", "blur amount", "1");
    const blendGamma = getValue(b, "blur", "blur gamma", "1");
    const blendWeighting = getValue(b, "blur", "blur weighting", "gaussian_sym");

    // Color filters
    const brightness = getValue(b, "filters", "brightness", "1");
    const contrast = getValue(b, "filters", "contrast", "1");
    const saturation = getValue(b, "filters", "saturation", "1");
    const explicitFilters = getValue(b, "filters", "filters", "");
    const hasCustomColor = Number(brightness) !== 1 || Number(contrast) !== 1 || Number(saturation) !== 1;
    const colorEnabled = explicitFilters !== ""
        ? toYesNo(explicitFilters, "no")
        : (hasCustomColor ? "yes" : "no");

    // Output & rendering
    const codec = getValue(b, "rendering", "encode preset", "h264");
    const gpuEncoding = getFirst(b, [
        ["gpu acceleration", "gpu encoding"],
        ["advanced rendering", "gpu"],
    ], "true");
    const encoder = toYesNo(gpuEncoding, "yes") === "yes" ? "hardware" : "software";
    const quality = getValue(b, "rendering", "quality", "15");
    const rawContainer = getValue(b, "advanced rendering", "video container", "mp4");
    const container = rawContainer.replace(/^\./, "").toLowerCase();
    const customOptions = getValue(b, "advanced rendering", "custom ffmpeg filters", "");

    return `[dedup]
enabled: ${dedupEnabled}
repeats: 100

[pre-interpolation]
enabled: ${preInterpEnabled}
fps: ${preInterpFps}

[interpolation]
enabled: ${interpEnabled}
engine: ${engine}
fps: ${interpFps}
speed: ${interpSpeed}
tuning: ${interpTuning}
algorithm: ${interpAlgorithm}
half size: yes
fast mode: no

[rife]
backend: vulkan
model: rife-v4.6

[mask]
enabled: no
method: peel
peel limit: 6
limit: 4.5
edge: 5
tolerance: 30
image: 
soft edge: 0

[blending]
enabled: ${blendEnabled}
fps: ${blendFps}
intensity: ${blendIntensity}
gamma: ${blendGamma}
weighting: ${blendWeighting}

[color]
enabled: ${colorEnabled}
brightness: ${brightness}
contrast: ${contrast}
saturation: ${saturation}
hue: 0
lut: 

[upscale]
enabled: no
resolution: 1440p
method: nearest

[output]
codec: ${codec}
encoder: ${encoder}
target: quality
quality: ${quality}
size: 10
effort: fast
container: ${container}
audio: mix
options: ${customOptions}`;
}

function convertInput() {
    const inputText = input.value.trim();
    let convertedText = "";
    
    if (langs[langIndex] === "smoothie") {
        convertedText = convertFromSmoothie(inputText);
    } else if (langs[langIndex] === "blur") {
        convertedText = convertFromBlur(inputText);
    }

    output.value = convertedText;
    updateOutputStatus(convertedText ? `CONVERTED FROM ${langs[langIndex].toUpperCase()} ✓` : "WAITING FOR INPUT", Boolean(convertedText));
}

convertLang.addEventListener("click", changeLang);
convert.addEventListener("click", convertInput);

// ============================================================
// UI POLISH: Live stats, Sample Loader, Clear, Copy & Download
// ============================================================
const clearBtn = document.querySelector("#clear-btn");
const copyBtn = document.querySelector("#copy-btn");
const downloadBtn = document.querySelector("#download-btn");
const sampleBtn = document.querySelector("#sample-btn");
const inputStats = document.querySelector("#input-stats");
const sectionStats = document.querySelector("#section-stats");
const outputStatus = document.querySelector("#output-status");

function updateInputStats() {
    const text = input.value;
    const lines = text.trim() === "" ? 0 : text.split("\n").length;
    const sections = Object.keys(parseConfig(text)).length;
    inputStats.textContent = `${lines} ${lines === 1 ? "line" : "lines"}`;
    sectionStats.textContent = `${sections} ${sections === 1 ? "section" : "sections"} detected`;
}

function updateOutputStatus(message, isReady) {
    outputStatus.textContent = message;
    outputStatus.classList.toggle("ready", isReady);
}

input.addEventListener("input", updateInputStats);

clearBtn.addEventListener("click", () => {
    input.value = "";
    output.value = "";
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
    const blob = new Blob([output.value], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "interpolini-recipe.ini";
    link.click();
    URL.revokeObjectURL(url);
});

const SAMPLE_SMOOTHIE = `[interpolation]
enabled: yes
fps: 1920
speed: medium
tuning: weak
algorithm: 23

[frame blending]
enabled: yes
fps: 60
intensity: 1.0
weighting: gaussian_sym

[color grading]
enabled: no
brightness: 1.0
saturation: 1.1
contrast: 1.1
hue: 0

[pre-interp]
enabled: yes
fps: 3x
model: rife-v4.6

[output]
container: .MP4`;

const SAMPLE_BLUR = `[blur v2.42]
- blur
  blur: true
  blur amount: 1
  blur output fps: 60
  blur weighting: gaussian_sym
  blur gamma: 1

- interpolation
  interpolate: true
  interpolated fps: 600
  interpolation method: svp

- pre-interpolation
  pre-interpolate: false
  pre-interpolated fps: 360

- deduplication
  deduplicate: true
  deduplicate method: svp

- rendering
  encode preset: h264
  quality: 15
  preview: false
  detailed filenames: false

- gpu acceleration
  gpu decoding: true
  gpu interpolation: true
  gpu encoding: true

- filters
  filters: false
  brightness: 1
  saturation: 1.1
  contrast: 1.1

- advanced rendering
  video container: mp4
  custom ffmpeg filters: 

- advanced interpolation
  svp interpolation preset: weak
  svp interpolation algorithm: 13
  interpolation speed: medium`;

sampleBtn.addEventListener("click", () => {
    const active = langs[langIndex];
    input.value = active === "blur" ? SAMPLE_BLUR : SAMPLE_SMOOTHIE;
    updateInputStats();
    convertInput();
});

// ============================================================
// THEME SWAPPER: Pretty (style.css) <-> Hideous (hideous.css)
// ============================================================
const themeStylesheet = document.querySelector("#theme-stylesheet");
const themeBtn = document.querySelector("#theme-btn");

let isHideous = localStorage.getItem("recipe-theme") === "hideous";

function applyTheme() {
    themeStylesheet.href = isHideous ? "hideous.css" : "style.css";
    themeBtn.textContent = isHideous ? "Fix My Eyes ✨" : "Ugly Mode 💀";
}

themeBtn.addEventListener("click", () => {
    isHideous = !isHideous;
    localStorage.setItem("recipe-theme", isHideous ? "hideous" : "pretty");
    applyTheme();
});

applyTheme();