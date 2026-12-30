// ============================================================
// UNIVERSAL RECIPE ENGINE (Pure JS — zero DOM dependencies)
// Architecture:
//   Smoothie (.ini)    ─┐                        ┌─▶ Smoothie (.ini)
//   Blur (.cfg)        ─┼─▶  Canonical Recipe   ─┼─▶ Blur v2 (.cfg)
//   Interpolini (.ini) ─┘    (Single Source)     └─▶ Interpolini (.ini)
// ============================================================

const FORMATS = {
    smoothie: {
        id: "smoothie",
        name: "Smoothie",
        ext: ".ini",
        filename: "recipe.ini",
    },
    blur: {
        id: "blur",
        name: "f0e Blur",
        ext: ".cfg",
        filename: ".blur-config.cfg",
    },
    interpolini: {
        id: "interpolini",
        name: "Interpolini",
        ext: ".ini",
        filename: "interpolini-recipe.ini",
    },
};

function createDefaultRecipe() {
    return {
        dedup: {
            enabled: false,
            threshold: 0.001,
            repeats: 100,
        },
        preInterp: {
            enabled: false,
            fps: "2x",
            model: "rife-v4.6",
        },
        interpolation: {
            enabled: true,
            engine: "svp",
            fps: "600",
            speed: "medium",
            tuning: "weak",
            algorithm: "13",
            blockSize: "auto",
            halfSize: true,
            fastMode: false,
            useGpu: true,
        },
        rife: {
            backend: "vulkan",
            model: "rife-v4.6",
        },
        blending: {
            enabled: true,
            fps: 60,
            intensity: 1.0,
            gamma: 1.0,
            weighting: "gaussian_sym",
            brightBlend: false,
        },
        mask: {
            enabled: false,
            method: "peel",
            peelLimit: 6,
            limit: 4.5,
            edge: 5,
            tolerance: 30,
            folderPath: "",
            fileName: "",
            softEdge: 0,
        },
        color: {
            enabled: false,
            brightness: 1.0,
            contrast: 1.0,
            saturation: 1.0,
            hue: 0,
            lutEnabled: false,
            lutPath: "",
            lutOpacity: 0.2,
        },
        timescale: {
            enabled: false,
            in: 1.0,
            out: 1.0,
            adjustAudioPitch: false,
        },
        upscale: {
            enabled: false,
            resolution: "1440p",
            method: "nearest",
        },
        output: {
            codec: "h264",
            encoder: "hardware",
            target: "quality",
            quality: 15,
            size: 10,
            effort: "fast",
            container: "mp4",
            audio: "mix",
            options: "",
        },
    };
}

// ============================================================
// SHARED PARSER & VALUE HELPERS
// ============================================================
function parseRawConfig(text) {
    const result = {};
    let currentSection = "";

    for (const rawLine of String(text || "").split("\n")) {
        const line = rawLine.trim();

        if (line === "" || line.startsWith("#")) {
            continue;
        }

        // [section] headers (Smoothie & Interpolini)
        if (line.startsWith("[") && line.endsWith("]")) {
            const header = line.slice(1, -1).trim().toLowerCase();
            if (!header.startsWith("blur v")) {
                currentSection = header;
                if (!result[currentSection]) result[currentSection] = {};
            }
            continue;
        }

        // "- section" headers (f0e/blur)
        if (line.startsWith("- ") && !line.includes(":")) {
            currentSection = line.slice(2).trim().toLowerCase();
            if (!result[currentSection]) result[currentSection] = {};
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

function getVal(config, section, key, fallback) {
    if (config[section] && config[section][key] !== undefined && config[section][key] !== "") {
        return config[section][key];
    }
    return fallback;
}

function getFirstVal(config, lookups, fallback) {
    for (const [section, key] of lookups) {
        if (config[section] && config[section][key] !== undefined && config[section][key] !== "") {
            return config[section][key];
        }
    }
    return fallback;
}

function toBool(value, fallback = false) {
    if (typeof value === "boolean") return value;
    if (value === undefined || value === null || value === "") return fallback;
    const norm = String(value).trim().toLowerCase();
    if (norm === "true" || norm === "yes" || norm === "1" || norm === "on") return true;
    if (norm === "false" || norm === "no" || norm === "0" || norm === "off") return false;
    return fallback;
}

function toNum(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function boolYesNo(val) {
    return val ? "yes" : "no";
}

function boolTrueFalse(val) {
    return val ? "true" : "false";
}

function cleanContainer(raw, fallback = "mp4") {
    const cleaned = String(raw || fallback).trim().replace(/^\./, "").toLowerCase();
    return cleaned || fallback;
}

// ============================================================
// AUTO-DETECTION
// ============================================================
function detectFormat(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed) return { format: null, reason: "" };

    const lower = trimmed.toLowerCase();
    const parsed = parseRawConfig(trimmed);
    const sections = Object.keys(parsed);

    let scores = { smoothie: 0, blur: 0, interpolini: 0 };

    // Strong structural markers
    if (/^\[blur v/m.test(lower) || /^- (blur|interpolation|rendering|filters)/m.test(lower)) {
        scores.blur += 6;
    }
    if (lower.includes("#{type:")) {
        scores.smoothie += 6;
    }

    // Section-name signals
    for (const sec of sections) {
        if (["frame blending", "pre-interp", "color grading", "artifact masking", "miscellaneous", "flowblur", "preview window", "lut"].includes(sec)) {
            scores.smoothie += 3;
        }
        if (["blur", "rendering", "gpu acceleration", "advanced rendering", "advanced interpolation", "filters", "deduplication"].includes(sec)) {
            scores.blur += 3;
        }
        if (["dedup", "pre-interpolation", "rife", "mask", "blending", "color", "upscale"].includes(sec)) {
            scores.interpolini += 3;
        }
    }

    // Key-level tiebreakers
    if (parsed.interpolation) {
        if ("interpolate" in parsed.interpolation || "interpolated fps" in parsed.interpolation) scores.blur += 4;
        if ("half size" in parsed.interpolation || "fast mode" in parsed.interpolation || "engine" in parsed.interpolation) scores.interpolini += 4;
        if ("block size" in parsed.interpolation || "use gpu" in parsed.interpolation || "masking" in parsed.interpolation) scores.smoothie += 4;
    }
    if (parsed.output) {
        if ("enc args" in parsed.output || "file format" in parsed.output) scores.smoothie += 4;
        if ("encoder" in parsed.output || "target" in parsed.output || "effort" in parsed.output) scores.interpolini += 4;
    }

    const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
    if (!best || best[1] === 0) {
        return { format: null, reason: "Unrecognized format" };
    }

    return {
        format: best[0],
        reason: `Auto-detected ${FORMATS[best[0]].name}`,
    };
}

// ============================================================
// PARSERS: Source Text -> Canonical Recipe
// ============================================================
function fromSmoothie(text) {
    const s = parseRawConfig(text);
    const r = createDefaultRecipe();

    // Dedup
    const dedupThresh = toNum(
        getFirstVal(s, [
            ["miscellaneous", "dedup threshold"],
            ["miscellaneous", "deduplication_threshold"],
        ], "0"),
        0
    );
    r.dedup.enabled = dedupThresh > 0;
    r.dedup.threshold = dedupThresh > 0 ? dedupThresh : 0.001;

    // Pre-interpolation
    r.preInterp.enabled = toBool(getVal(s, "pre-interp", "enabled", "no"), false);
    r.preInterp.fps = getFirstVal(s, [
        ["pre-interp", "factor"],
        ["pre-interp", "fps"],
    ], "2x");
    r.preInterp.model = getVal(s, "pre-interp", "model", "rife-v4.6");
    r.rife.model = r.preInterp.model;

    // Interpolation
    r.interpolation.enabled = toBool(getVal(s, "interpolation", "enabled", "yes"), true);
    r.interpolation.engine = getVal(s, "interpolation", "engine", "svp").toLowerCase();
    r.interpolation.fps = getVal(s, "interpolation", "fps", "1920");
    r.interpolation.speed = getVal(s, "interpolation", "speed", "medium").toLowerCase();
    r.interpolation.tuning = getVal(s, "interpolation", "tuning", "weak").toLowerCase();
    r.interpolation.algorithm = getVal(s, "interpolation", "algorithm", "23");
    r.interpolation.blockSize = getVal(s, "interpolation", "block size", "auto").toLowerCase();
    r.interpolation.useGpu = toBool(getVal(s, "interpolation", "use gpu", "no"), false);

    // Frame blending
    r.blending.enabled = toBool(getVal(s, "frame blending", "enabled", "yes"), true);
    r.blending.fps = toNum(getVal(s, "frame blending", "fps", "60"), 60);
    r.blending.intensity = toNum(getVal(s, "frame blending", "intensity", "1.0"), 1.0);
    r.blending.weighting = getVal(s, "frame blending", "weighting", "equal").toLowerCase();
    r.blending.brightBlend = toBool(getVal(s, "frame blending", "bright blend", "no"), false);

    // Masking
    r.mask.enabled = toBool(
        getFirstVal(s, [
            ["artifact masking", "enabled"],
            ["interpolation", "masking"],
        ], "no"),
        false
    );
    r.mask.method = r.mask.enabled ? "image" : "peel";
    r.mask.folderPath = getVal(s, "artifact masking", "folder path", "");
    r.mask.fileName = getVal(s, "artifact masking", "file name", "");

    // Color grading + LUT
    r.color.enabled = toBool(getVal(s, "color grading", "enabled", "no"), false);
    r.color.brightness = toNum(getVal(s, "color grading", "brightness", "1.0"), 1.0);
    r.color.contrast = toNum(getVal(s, "color grading", "contrast", "1.0"), 1.0);
    r.color.saturation = toNum(getVal(s, "color grading", "saturation", "1.0"), 1.0);
    r.color.hue = toNum(getVal(s, "color grading", "hue", "0"), 0);
    r.color.lutEnabled = toBool(
        getFirstVal(s, [
            ["lut", "enabled"],
            ["lut", "enable"],
        ], "no"),
        false
    );
    r.color.lutPath = getVal(s, "lut", "path", "");
    r.color.lutOpacity = toNum(getVal(s, "lut", "opacity", "0.2"), 0.2);

    // Timescale
    r.timescale.in = toNum(getVal(s, "timescale", "in", "1.0"), 1.0);
    r.timescale.out = toNum(getVal(s, "timescale", "out", "1.0"), 1.0);
    r.timescale.enabled = r.timescale.in !== 1 || r.timescale.out !== 1;

    // Output
    r.output.container = cleanContainer(getVal(s, "output", "container", ".mp4"), "mp4");
    const encArgs = getVal(s, "output", "enc args", "").toLowerCase();
    if (encArgs.includes("h265") || encArgs.includes("hevc")) r.output.codec = "h265";
    else if (encArgs.includes("av1")) r.output.codec = "av1";
    else r.output.codec = "h264";

    if (encArgs.includes("cpu") || encArgs.includes("libx264") || encArgs.includes("libx265")) {
        r.output.encoder = "software";
    } else if (encArgs.includes("nvenc") || encArgs.includes("amf") || encArgs.includes("qsv") || encArgs.includes("gpu")) {
        r.output.encoder = "hardware";
    }

    return r;
}

function fromBlur(text) {
    const b = parseRawConfig(text);
    const r = createDefaultRecipe();

    // Dedup (Blur v2 + v1)
    r.dedup.enabled = toBool(
        getFirstVal(b, [
            ["deduplication", "deduplicate"],
            ["advanced rendering", "deduplicate"],
        ], "false"),
        false
    );
    r.dedup.threshold = toNum(getVal(b, "advanced deduplication", "deduplicate threshold", "0.001"), 0.001);

    // Pre-interpolation (Blur v2)
    r.preInterp.enabled = toBool(getVal(b, "pre-interpolation", "pre-interpolate", "false"), false);
    r.preInterp.fps = getVal(b, "pre-interpolation", "pre-interpolated fps", "360");

    // Interpolation
    r.interpolation.enabled = toBool(getVal(b, "interpolation", "interpolate", "true"), true);
    const rawEngine = getFirstVal(b, [
        ["interpolation", "interpolation method"],
        ["advanced interpolation", "interpolation program (svp/rife/rife-ncnn)"],
    ], "svp").toLowerCase();
    r.interpolation.engine = rawEngine.startsWith("rife") ? "rife" : rawEngine;
    r.interpolation.fps = getVal(b, "interpolation", "interpolated fps", "600");
    r.interpolation.speed = getFirstVal(b, [
        ["advanced interpolation", "interpolation speed"],
        ["advanced interpolation", "svp interpolation speed"],
    ], "medium").toLowerCase();
    r.interpolation.tuning = getFirstVal(b, [
        ["advanced interpolation", "svp interpolation preset"],
        ["advanced interpolation", "interpolation tuning"],
    ], "weak").toLowerCase();
    r.interpolation.algorithm = getFirstVal(b, [
        ["advanced interpolation", "svp interpolation algorithm"],
        ["advanced interpolation", "interpolation algorithm"],
    ], "13");
    r.interpolation.blockSize = getVal(b, "advanced interpolation", "interpolation block size", "auto").toLowerCase();
    r.interpolation.useGpu = toBool(
        getFirstVal(b, [
            ["gpu acceleration", "gpu interpolation"],
            ["advanced rendering", "gpu"],
        ], "true"),
        true
    );

    // Blending ("- blur")
    r.blending.enabled = toBool(getVal(b, "blur", "blur", "true"), true);
    r.blending.fps = toNum(getVal(b, "blur", "blur output fps", "60"), 60);
    r.blending.intensity = toNum(getVal(b, "blur", "blur amount", "1"), 1.0);
    r.blending.gamma = toNum(getVal(b, "blur", "blur gamma", "1"), 1.0);
    r.blending.weighting = getVal(b, "blur", "blur weighting", "gaussian_sym").toLowerCase();

    // Filters -> Color
    r.color.brightness = toNum(getVal(b, "filters", "brightness", "1"), 1.0);
    r.color.contrast = toNum(getVal(b, "filters", "contrast", "1"), 1.0);
    r.color.saturation = toNum(getVal(b, "filters", "saturation", "1"), 1.0);
    const explicitFilters = getVal(b, "filters", "filters", "");
    const nonDefaultColor = r.color.brightness !== 1 || r.color.contrast !== 1 || r.color.saturation !== 1;
    r.color.enabled = explicitFilters !== "" ? toBool(explicitFilters, false) : nonDefaultColor;

    // Timescale
    r.timescale.in = toNum(getVal(b, "timescale", "input timescale", "1"), 1.0);
    r.timescale.out = toNum(getVal(b, "timescale", "output timescale", "1"), 1.0);
    r.timescale.adjustAudioPitch = toBool(getVal(b, "timescale", "adjust timescaled audio pitch", "false"), false);
    const explicitTs = getVal(b, "timescale", "timescale", "");
    r.timescale.enabled = explicitTs !== "" ? toBool(explicitTs, false) : (r.timescale.in !== 1 || r.timescale.out !== 1);

    // Output
    r.output.codec = getVal(b, "rendering", "encode preset", "h264").toLowerCase();
    const gpuEnc = toBool(
        getFirstVal(b, [
            ["gpu acceleration", "gpu encoding"],
            ["advanced rendering", "gpu"],
        ], "true"),
        true
    );
    r.output.encoder = gpuEnc ? "hardware" : "software";
    r.output.quality = toNum(getVal(b, "rendering", "quality", "15"), 15);
    r.output.container = cleanContainer(getVal(b, "advanced rendering", "video container", "mp4"), "mp4");
    r.output.options = getVal(b, "advanced rendering", "custom ffmpeg filters", "");

    return r;
}

function fromInterpolini(text) {
    const i = parseRawConfig(text);
    const r = createDefaultRecipe();

    // Dedup
    r.dedup.enabled = toBool(getVal(i, "dedup", "enabled", "no"), false);
    r.dedup.repeats = toNum(getVal(i, "dedup", "repeats", "100"), 100);

    // Pre-interpolation
    r.preInterp.enabled = toBool(getVal(i, "pre-interpolation", "enabled", "no"), false);
    r.preInterp.fps = getVal(i, "pre-interpolation", "fps", "2x");

    // Interpolation
    r.interpolation.enabled = toBool(getVal(i, "interpolation", "enabled", "yes"), true);
    r.interpolation.engine = getVal(i, "interpolation", "engine", "svp").toLowerCase();
    r.interpolation.fps = getVal(i, "interpolation", "fps", "4x");
    r.interpolation.speed = getVal(i, "interpolation", "speed", "medium").toLowerCase();
    r.interpolation.tuning = getVal(i, "interpolation", "tuning", "weak").toLowerCase();
    r.interpolation.algorithm = getVal(i, "interpolation", "algorithm", "13");
    r.interpolation.halfSize = toBool(getVal(i, "interpolation", "half size", "yes"), true);
    r.interpolation.fastMode = toBool(getVal(i, "interpolation", "fast mode", "no"), false);

    // RIFE
    r.rife.backend = getVal(i, "rife", "backend", "vulkan").toLowerCase();
    r.rife.model = getVal(i, "rife", "model", "rife-v4.6");
    r.preInterp.model = r.rife.model;

    // Mask
    r.mask.enabled = toBool(getVal(i, "mask", "enabled", "no"), false);
    r.mask.method = getVal(i, "mask", "method", "peel").toLowerCase();
    r.mask.peelLimit = toNum(getVal(i, "mask", "peel limit", "6"), 6);
    r.mask.limit = toNum(getVal(i, "mask", "limit", "4.5"), 4.5);
    r.mask.edge = toNum(getVal(i, "mask", "edge", "5"), 5);
    r.mask.tolerance = toNum(getVal(i, "mask", "tolerance", "30"), 30);
    r.mask.softEdge = toNum(getVal(i, "mask", "soft edge", "0"), 0);

    const imgPath = getVal(i, "mask", "image", "");
    if (imgPath) {
        const lastSlash = Math.max(imgPath.lastIndexOf("/"), imgPath.lastIndexOf("\\"));
        if (lastSlash !== -1) {
            r.mask.folderPath = imgPath.slice(0, lastSlash);
            r.mask.fileName = imgPath.slice(lastSlash + 1);
        } else {
            r.mask.fileName = imgPath;
        }
    }

    // Blending
    r.blending.enabled = toBool(getVal(i, "blending", "enabled", "yes"), true);
    r.blending.fps = toNum(getVal(i, "blending", "fps", "60"), 60);
    r.blending.intensity = toNum(getVal(i, "blending", "intensity", "1"), 1.0);
    r.blending.gamma = toNum(getVal(i, "blending", "gamma", "1"), 1.0);
    r.blending.weighting = getVal(i, "blending", "weighting", "gaussian_sym").toLowerCase();

    // Color
    r.color.enabled = toBool(getVal(i, "color", "enabled", "no"), false);
    r.color.brightness = toNum(getVal(i, "color", "brightness", "1"), 1.0);
    r.color.contrast = toNum(getVal(i, "color", "contrast", "1"), 1.0);
    r.color.saturation = toNum(getVal(i, "color", "saturation", "1"), 1.0);
    r.color.hue = toNum(getVal(i, "color", "hue", "0"), 0);
    r.color.lutPath = getVal(i, "color", "lut", "");
    r.color.lutEnabled = r.color.lutPath !== "";

    // Upscale
    r.upscale.enabled = toBool(getVal(i, "upscale", "enabled", "no"), false);
    r.upscale.resolution = getVal(i, "upscale", "resolution", "1440p");
    r.upscale.method = getVal(i, "upscale", "method", "nearest").toLowerCase();

    // Output
    r.output.codec = getVal(i, "output", "codec", "h264").toLowerCase();
    r.output.encoder = getVal(i, "output", "encoder", "hardware").toLowerCase();
    r.output.target = getVal(i, "output", "target", "quality").toLowerCase();
    r.output.quality = toNum(getVal(i, "output", "quality", "15"), 15);
    r.output.size = toNum(getVal(i, "output", "size", "10"), 10);
    r.output.effort = getVal(i, "output", "effort", "fast").toLowerCase();
    r.output.container = cleanContainer(getVal(i, "output", "container", "mp4"), "mp4");
    r.output.audio = getVal(i, "output", "audio", "mix").toLowerCase();
    r.output.options = getVal(i, "output", "options", "");

    return r;
}

// ============================================================
// SERIALIZERS: Canonical Recipe -> Target Config String
// ============================================================
function toInterpolini(r) {
    let maskImage = "";
    if (r.mask.folderPath && r.mask.fileName) {
        const sep = r.mask.folderPath.endsWith("/") || r.mask.folderPath.endsWith("\\") ? "" : "/";
        maskImage = `${r.mask.folderPath}${sep}${r.mask.fileName}`;
    } else if (r.mask.fileName) {
        maskImage = r.mask.fileName;
    }

    const lutPath = r.color.lutEnabled ? r.color.lutPath : "";

    return `[dedup]
enabled: ${boolYesNo(r.dedup.enabled)}
repeats: ${r.dedup.repeats}

[pre-interpolation]
enabled: ${boolYesNo(r.preInterp.enabled)}
fps: ${r.preInterp.fps}

[interpolation]
enabled: ${boolYesNo(r.interpolation.enabled)}
engine: ${r.interpolation.engine}
fps: ${r.interpolation.fps}
speed: ${r.interpolation.speed}
tuning: ${r.interpolation.tuning}
algorithm: ${r.interpolation.algorithm}
half size: ${boolYesNo(r.interpolation.halfSize)}
fast mode: ${boolYesNo(r.interpolation.fastMode)}

[rife]
backend: ${r.rife.backend}
model: ${r.rife.model || r.preInterp.model}

[mask]
enabled: ${boolYesNo(r.mask.enabled)}
method: ${r.mask.method}
peel limit: ${r.mask.peelLimit}
limit: ${r.mask.limit}
edge: ${r.mask.edge}
tolerance: ${r.mask.tolerance}
image: ${maskImage}
soft edge: ${r.mask.softEdge}

[blending]
enabled: ${boolYesNo(r.blending.enabled)}
fps: ${r.blending.fps}
intensity: ${r.blending.intensity}
gamma: ${r.blending.gamma}
weighting: ${r.blending.weighting}

[color]
enabled: ${boolYesNo(r.color.enabled)}
brightness: ${r.color.brightness}
contrast: ${r.color.contrast}
saturation: ${r.color.saturation}
hue: ${r.color.hue}
lut: ${lutPath}

[upscale]
enabled: ${boolYesNo(r.upscale.enabled)}
resolution: ${r.upscale.resolution}
method: ${r.upscale.method}

[output]
codec: ${r.output.codec}
encoder: ${r.output.encoder}
target: ${r.output.target}
quality: ${r.output.quality}
size: ${r.output.size}
effort: ${r.output.effort}
container: ${cleanContainer(r.output.container)}
audio: ${r.output.audio}
options: ${r.output.options}`;
}

function toSmoothie(r) {
    const dedupThreshold = r.dedup.enabled ? r.dedup.threshold : 0.0;
    const container = `.${cleanContainer(r.output.container).toUpperCase()}`;
    const codecLabel = r.output.codec.toUpperCase();
    const encTarget = r.output.encoder === "software" ? "CPU" : "NVENC";
    const encArgs = `${codecLabel} ${encTarget}`;
    const model = r.preInterp.model || r.rife.model || "rife-v4.6";

    return `[interpolation]
enabled: ${boolYesNo(r.interpolation.enabled)}
masking: ${boolYesNo(r.mask.enabled)}
fps: ${r.interpolation.fps}
speed: ${r.interpolation.speed}
tuning: ${r.interpolation.tuning}
algorithm: ${r.interpolation.algorithm}
block size: ${r.interpolation.blockSize}
use gpu: ${boolYesNo(r.interpolation.useGpu)}
area:

[frame blending]
enabled: ${boolYesNo(r.blending.enabled)}
fps: ${r.blending.fps}
intensity: ${r.blending.intensity}
weighting: ${r.blending.weighting}
bright blend: ${boolYesNo(r.blending.brightBlend)}

[flowblur]
enabled: no
masking: no
amount: 125
do blending: after

[output]
process: ffmpeg
enc args: ${encArgs}
file format: %FILENAME% ~ %FRUIT%
container: ${container}

[preview window]
enabled: no
process: ffplay
output args: -f yuv4mpegpipe -

[artifact masking]
enabled: ${boolYesNo(r.mask.enabled)}
feathering: no
folder path: ${r.mask.folderPath}
file name: ${r.mask.fileName}

[miscellaneous]
source plugin: bestsource
play ding: no
always verbose: no
dedup threshold: ${dedupThreshold}
global output folder:
source indexing: no
ffmpeg options: -loglevel error -i - -hide_banner -stats -stats_period 0.15
ffplay options: -loglevel quiet -i - -autoexit -window_title smoothie.preview

[timescale]
in: ${r.timescale.enabled ? r.timescale.in : 1.0}
out: ${r.timescale.enabled ? r.timescale.out : 1.0}

[color grading]
enabled: ${boolYesNo(r.color.enabled)}
brightness: ${r.color.brightness}
saturation: ${r.color.saturation}
contrast: ${r.color.contrast}
hue: ${r.color.hue}
coring: no

[lut]
enabled: ${boolYesNo(r.color.lutEnabled && Boolean(r.color.lutPath))}
path: ${r.color.lutPath}
opacity: ${r.color.lutOpacity}

[pre-interp]
enabled: ${boolYesNo(r.preInterp.enabled)}
masking: no
factor: ${r.preInterp.fps}
model: ${model}
gpu id: 0
gpu thread: 1
test-time augmentation: no
uhd: no
scene change: no`;
}

function toBlur(r) {
    const gpuEncoding = r.output.encoder === "hardware";
    const blockSize = r.interpolation.blockSize === "auto" ? "8" : r.interpolation.blockSize;

    return `[blur v2.42]
- blur
  blur: ${boolTrueFalse(r.blending.enabled)}
  blur amount: ${r.blending.intensity}
  blur output fps: ${r.blending.fps}
  blur weighting: ${r.blending.weighting}
  blur gamma: ${r.blending.gamma}

- interpolation
  interpolate: ${boolTrueFalse(r.interpolation.enabled)}
  interpolated fps: ${r.interpolation.fps}
  interpolation method: ${r.interpolation.engine}

- pre-interpolation
  pre-interpolate: ${boolTrueFalse(r.preInterp.enabled)}
  pre-interpolated fps: ${r.preInterp.fps}

- deduplication
  deduplicate: ${boolTrueFalse(r.dedup.enabled)}
  deduplicate method: svp

- rendering
  encode preset: ${r.output.codec}
  quality: ${r.output.quality}
  preview: false
  detailed filenames: false
  copy dates: false

- gpu acceleration
  gpu decoding: ${boolTrueFalse(gpuEncoding)}
  gpu interpolation: ${boolTrueFalse(r.interpolation.useGpu)}
  gpu encoding: ${boolTrueFalse(gpuEncoding)}

- timescale
  timescale: ${boolTrueFalse(r.timescale.enabled)}
  input timescale: ${r.timescale.in}
  output timescale: ${r.timescale.out}
  adjust timescaled audio pitch: ${boolTrueFalse(r.timescale.adjustAudioPitch)}

- filters
  filters: ${boolTrueFalse(r.color.enabled)}
  brightness: ${r.color.brightness}
  saturation: ${r.color.saturation}
  contrast: ${r.color.contrast}

- advanced
  advanced: false

- advanced deduplication
  deduplicate range: 2
  deduplicate threshold: ${r.dedup.threshold}

- advanced rendering
  video container: ${cleanContainer(r.output.container)}
  custom ffmpeg filters: ${r.output.options}
  debug: false

- advanced blur
  blur weighting gaussian std dev: 1
  blur weighting gaussian mean: 2
  blur weighting gaussian bound: [0,2]

- advanced interpolation
  svp interpolation preset: ${r.interpolation.tuning}
  svp interpolation algorithm: ${r.interpolation.algorithm}
  interpolation speed: ${r.interpolation.speed}
  interpolation block size: ${blockSize}`;
}

// ============================================================
// PUBLIC CONVERSION & COMPATIBILITY API
// ============================================================
function parseToRecipe(text, sourceFormat) {
    if (sourceFormat === "smoothie") return fromSmoothie(text);
    if (sourceFormat === "blur") return fromBlur(text);
    if (sourceFormat === "interpolini") return fromInterpolini(text);
    return createDefaultRecipe();
}

function serializeRecipe(recipe, targetFormat) {
    if (targetFormat === "smoothie") return toSmoothie(recipe);
    if (targetFormat === "blur") return toBlur(recipe);
    if (targetFormat === "interpolini") return toInterpolini(recipe);
    return "";
}

function getCompatibilityNotes(recipe, sourceFormat, targetFormat) {
    const notes = [];

    if (sourceFormat && sourceFormat === targetFormat) {
        notes.push({
            level: "info",
            text: `Source and target are both ${FORMATS[targetFormat].name} — output was normalized cleanly.`,
        });
    }

    if (targetFormat === "blur") {
        if (recipe.color.enabled && Number(recipe.color.hue) !== 0) {
            notes.push({
                level: "warn",
                text: "f0e Blur has no Hue filter (brightness, contrast & saturation were kept).",
            });
        }
        if (recipe.color.lutEnabled && recipe.color.lutPath) {
            notes.push({
                level: "warn",
                text: "f0e Blur has no native LUT field — apply LUTs via custom ffmpeg filters if needed.",
            });
        }
        if (recipe.mask.enabled) {
            notes.push({
                level: "warn",
                text: "f0e Blur does not support artifact or peel masking.",
            });
        }
        if (recipe.upscale.enabled) {
            notes.push({
                level: "warn",
                text: "f0e Blur does not have a built-in upscaler section.",
            });
        }
        if (String(recipe.interpolation.fps).toLowerCase().endsWith("x") && recipe.interpolation.enabled) {
            notes.push({
                level: "info",
                text: `Multiplier FPS (${recipe.interpolation.fps}) was preserved — double-check if your Blur build expects a numeric FPS (e.g. 600).`,
            });
        }
    }

    if (targetFormat === "smoothie") {
        if (recipe.blending.enabled && Number(recipe.blending.gamma) !== 1) {
            notes.push({
                level: "warn",
                text: "Smoothie does not have a separate frame-blending gamma setting.",
            });
        }
        if (recipe.upscale.enabled) {
            notes.push({
                level: "warn",
                text: "Smoothie has no [upscale] section.",
            });
        }
        if (recipe.mask.enabled && recipe.mask.method === "peel") {
            notes.push({
                level: "warn",
                text: "Smoothie uses image-based [artifact masking] rather than Interpolini's peel masking.",
            });
        }
        if (recipe.interpolation.enabled && recipe.interpolation.engine === "rife") {
            notes.push({
                level: "info",
                text: "Smoothie runs RIFE in [pre-interp] while main [interpolation] uses SVP.",
            });
        }
    }

    if (targetFormat === "interpolini") {
        if (recipe.timescale.enabled && (Number(recipe.timescale.in) !== 1 || Number(recipe.timescale.out) !== 1)) {
            notes.push({
                level: "warn",
                text: "Interpolini has no [timescale] section — timescale settings were omitted.",
            });
        }
        if (recipe.blending.enabled && recipe.blending.brightBlend) {
            notes.push({
                level: "info",
                text: "Smoothie's bright blend option has no direct 1:1 toggle in Interpolini.",
            });
        }
    }

    return notes;
}

// ============================================================
// PRESETS & SAMPLES
// ============================================================
const PRESETS = {
    clean60: {
        label: "Clean 60fps",
        desc: "Balanced SVP 600fps → 60fps gaussian_sym blur",
        build() {
            const r = createDefaultRecipe();
            r.dedup.enabled = true;
            r.interpolation.fps = "600";
            r.interpolation.speed = "medium";
            r.interpolation.tuning = "weak";
            r.interpolation.algorithm = "13";
            r.blending.fps = 60;
            r.blending.intensity = 1.0;
            r.blending.weighting = "gaussian_sym";
            r.output.quality = 15;
            return r;
        },
    },
    heavyMontage: {
        label: "Heavy Montage",
        desc: "Silky 1920fps → 60fps heavy blur + slight color pop",
        build() {
            const r = createDefaultRecipe();
            r.dedup.enabled = false;
            r.interpolation.fps = "1920";
            r.interpolation.speed = "medium";
            r.interpolation.tuning = "weak";
            r.interpolation.algorithm = "23";
            r.blending.fps = 60;
            r.blending.intensity = 1.6;
            r.blending.weighting = "gaussian_sym";
            r.color.enabled = true;
            r.color.contrast = 1.1;
            r.color.saturation = 1.12;
            r.output.quality = 14;
            return r;
        },
    },
    rifePreInterp: {
        label: "RIFE + SVP",
        desc: "RIFE 2x pre-interp into 4x SVP for low-FPS clips",
        build() {
            const r = createDefaultRecipe();
            r.dedup.enabled = true;
            r.preInterp.enabled = true;
            r.preInterp.fps = "2x";
            r.preInterp.model = "rife-v4.6";
            r.rife.model = "rife-v4.6";
            r.interpolation.fps = "4x";
            r.interpolation.speed = "medium";
            r.interpolation.tuning = "weak";
            r.interpolation.algorithm = "13";
            r.blending.fps = 60;
            r.blending.intensity = 1.0;
            r.blending.weighting = "gaussian_sym";
            return r;
        },
    },
    crisp120: {
        label: "Crisp 120fps",
        desc: "High-framerate 1200fps → 120fps light equal blur",
        build() {
            const r = createDefaultRecipe();
            r.dedup.enabled = true;
            r.interpolation.fps = "1200";
            r.interpolation.speed = "fast";
            r.interpolation.tuning = "film";
            r.interpolation.algorithm = "13";
            r.blending.fps = 120;
            r.blending.intensity = 0.6;
            r.blending.weighting = "equal";
            r.output.quality = 16;
            r.output.container = "mkv";
            return r;
        },
    },
};

const SAMPLES = {
    smoothie: toSmoothie(PRESETS.heavyMontage.build()),
    blur: toBlur(PRESETS.clean60.build()),
    interpolini: toInterpolini(PRESETS.rifePreInterp.build()),
};

// Expose cleanly for both Browser (window) and Node testing (module.exports)
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        FORMATS,
        PRESETS,
        SAMPLES,
        createDefaultRecipe,
        parseRawConfig,
        detectFormat,
        parseToRecipe,
        serializeRecipe,
        getCompatibilityNotes,
    };
}
