const toast = document.getElementById("toast");
const heroVideo = document.querySelector(".hero-video");
let toastTimer;

if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  heroVideo.pause();
  heroVideo.removeAttribute("autoplay");
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 4200);
}

const SHOWCASE_CONFIG = {
  key: { tolerance: 34, softness: 2, greenMargin: 8, rampPerSoftness: 8, cropAlpha: 1, speckArea: 30, fallback: [0, 177, 64] },
  timing: { duration: 15000, stage: 5000, transition: 500 },
  autoDetectBoardRects: true,
  layouts: {
    auto: {
      scale: 0.38, x: 0.62, groundY: 0.78, direction: -1, travel: 0.28, boardDetection: "yellow",
      board: { left: 0.450, top: 0.165, width: 0.520, height: 0.400 },
      wheels: [{ id: "auto-front", x: 60, y: 376, radius: 59 }, { id: "auto-rear", x: 503, y: 376, radius: 58 }]
    },
    cycle: {
      scale: 0.38, x: 0.52, groundY: 0.78, direction: -1, travel: 0.30, boardDetection: "yellow",
      board: { left: 0.510, top: 0.010, width: 0.480, height: 0.480 },
      wheels: [{ id: "cycle-front", x: 84, y: 251, radius: 80 }, { id: "cycle-rear", x: 513, y: 251, radius: 82 }]
    },
    roadside: {
      scale: 0.62, x: 0.28, groundY: 0.62, direction: 0, travel: 0, boardDetection: "neutral",
      boardTrim: { left: 0, right: 1, top: 0, bottom: 1 },
      board: { left: 0.059, top: 0.106, width: 0.912, height: 0.468 },
      wheels: []
    }
  }
};

const showcaseRoot = document.getElementById("odShowcase");
const showcaseStage = document.getElementById("showcase-stage");
const showcaseStatus = document.getElementById("showcase-status");
const showcaseLabel = document.getElementById("showcase-stage-label");
const showcaseScenes = Array.from(document.querySelectorAll("[data-showcase-scene]"));
const showcaseBoards = Array.from(document.querySelectorAll("[data-showcase-board]"));
const showcaseHeadInput = document.getElementById("showcase-headline-input");
const showcaseOfferInput = document.getElementById("showcase-offer-input");
const showcasePhoneInput = document.getElementById("showcase-phone-input");
const showcaseMarqueeInput = document.getElementById("showcase-marquee");
const showcaseColorHex = document.getElementById("showcase-color-hex");
const showcaseColorPicker = document.getElementById("showcase-color-picker");
const showcaseColorError = document.getElementById("showcase-color-error");
const showcaseUploadStatus = document.getElementById("showcase-upload-status");
const showcaseRemoveImageButton = document.getElementById("showcase-remove-image");
const showcaseTextNote = document.getElementById("showcase-text-note");
const showcasePauseButton = document.getElementById("showcase-pause");
const showcaseTextControls = [
  showcaseHeadInput,
  showcaseOfferInput,
  showcasePhoneInput,
  showcaseMarqueeInput,
  ...document.querySelectorAll("[data-ad-weight]")
];
const stageOrder = ["auto", "cycle", "roadside"];
const stageLabels = {
  auto: "Advertising Auto",
  cycle: "Advertising Cycle Rickshaw",
  roadside: "Roadside Hoarding"
};
const reducedShowcaseMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const showcaseDuration = SHOWCASE_CONFIG.timing.duration;
const stageDuration = SHOWCASE_CONFIG.timing.stage;
const transitionDuration = SHOWCASE_CONFIG.timing.transition;
const templateCanvases = Array.from(document.querySelectorAll(".showcase-template"));
const showcaseCanvasSources = new Map();
const showcaseRawTemplates = new Map();
const showcaseToleranceInput = document.getElementById("showcase-tolerance");
const showcaseSoftnessInput = document.getElementById("showcase-softness");
const showcaseToleranceValue = document.getElementById("showcase-tolerance-value");
const showcaseSoftnessValue = document.getElementById("showcase-softness-value");
const showcaseCheckerboardInput = document.getElementById("showcase-checkerboard");
let showcaseElapsed = 0;
let showcaseFrame = 0;
let showcaseLastFrame = 0;
let showcasePaused = reducedShowcaseMotion;
let hasImage = false;
let showcaseFallbackCount = 0;
let showcaseCutoutTimer = 0;

function isValidShowcaseHex(value) {
  return /^#[\da-f]{6}$/i.test(value);
}

function showcaseLuminance(hex) {
  const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function colorWithAlpha(hex, alpha) {
  const red = parseInt(hex.slice(1, 3), 16);
  const green = parseInt(hex.slice(3, 5), 16);
  const blue = parseInt(hex.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function updateShowcaseCopy() {
  const headline = showcaseHeadInput.value.trim();
  const offer = showcaseOfferInput.value.trim();
  const phone = showcasePhoneInput.value.trim();
  showcaseBoards.forEach((board) => {
    const headlineElement = board.querySelector("[data-showcase-headline]");
    const placeholder = board.querySelector("[data-showcase-placeholder]");
    const offerElement = board.querySelector("[data-showcase-offer]");
    const phoneElement = board.querySelector("[data-showcase-phone]");
    headlineElement.textContent = headline;
    headlineElement.hidden = hasImage || !headline;
    placeholder.hidden = hasImage || Boolean(headline);
    offerElement.textContent = offer;
    offerElement.hidden = hasImage || !offer;
    phoneElement.textContent = phone;
    phoneElement.hidden = hasImage || !phone;
  });
  showcaseStage.classList.toggle("showcase-marquee-on", !hasImage && showcaseMarqueeInput.checked && offer.length > 22);
}

function syncShowcaseImageState() {
  showcaseRoot.classList.toggle("has-image", hasImage);
  showcaseTextControls.forEach((control) => {
    control.disabled = hasImage;
  });
  showcaseRemoveImageButton.disabled = !hasImage;
  showcaseTextNote.hidden = !hasImage;
  showcaseBoards.forEach((board) => {
    board.querySelector(".board-artwork").hidden = !hasImage;
  });
  updateShowcaseCopy();
}

function applyShowcaseColor(value) {
  const normalized = value.toUpperCase();
  const ink = showcaseLuminance(normalized) > 0.179 ? "#171816" : "#FFFFFF";
  showcaseColorHex.value = normalized;
  showcaseColorPicker.value = normalized;
  showcaseColorHex.setAttribute("aria-invalid", "false");
  showcaseColorError.hidden = true;
  showcaseStage.style.setProperty("--brand-color", normalized);
  showcaseStage.style.setProperty("--brand-ink", ink);
  showcaseStage.style.setProperty("--brand-label", colorWithAlpha(normalized, 0.9));
  showcaseStage.style.setProperty("--brand-glow", colorWithAlpha(normalized, 0.2));
  document.querySelectorAll("[data-brand-swatch]").forEach((swatch) => {
    swatch.setAttribute("aria-pressed", String(swatch.dataset.brandSwatch.toUpperCase() === normalized));
  });
}

function updateShowcaseColor() {
  const value = showcaseColorHex.value.trim();
  const valid = isValidShowcaseHex(value);
  showcaseColorHex.setAttribute("aria-invalid", String(!valid));
  showcaseColorError.hidden = valid;
  if (valid) applyShowcaseColor(value);
}

function setArtworkFit(fit) {
  showcaseBoards.forEach((board) => board.style.setProperty("--art-fit", fit));
  document.querySelectorAll("[data-art-fit]").forEach((button) => {
    const selected = button.dataset.artFit === fit;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function setShowcaseWeight(weight) {
  showcaseStage.style.setProperty("--ad-font-weight", weight);
  document.querySelectorAll("[data-ad-weight]").forEach((button) => {
    const selected = button.dataset.adWeight === weight;
    button.setAttribute("aria-pressed", String(selected));
  });
}

function updateShowcaseCutoutSettings() {
  showcaseToleranceValue.value = showcaseToleranceInput.value;
  showcaseToleranceValue.textContent = showcaseToleranceInput.value;
  showcaseSoftnessValue.value = `${showcaseSoftnessInput.value} px`;
  showcaseSoftnessValue.textContent = `${showcaseSoftnessInput.value} px`;
  window.clearTimeout(showcaseCutoutTimer);
  showcaseCutoutTimer = window.setTimeout(() => {
    try {
      templateCanvases.forEach((canvas) => processShowcaseTemplate(canvas));
    } catch (error) {
      console.error("Showcase cut-out settings could not be applied:", error);
      showcaseStatus.hidden = false;
      showcaseStatus.textContent = "The cut-out preview could not be updated.";
    }
  }, 160);
}

function setArtworkFile(file) {
  if (!file || !file.type.startsWith("image/")) {
    showcaseUploadStatus.textContent = "Choose a valid image file.";
    return;
  }

  const nextUrl = URL.createObjectURL(file);
  const probe = new Image();
  probe.onload = () => {
    const previousUrl = showcaseBoards[0].querySelector(".board-artwork").getAttribute("src");
    showcaseBoards.forEach((board) => {
      const artwork = board.querySelector(".board-artwork");
      artwork.src = nextUrl;
      artwork.hidden = false;
    });
    hasImage = true;
    syncShowcaseImageState();
    showcaseUploadStatus.textContent = `${file.name} added to all boards`;
    if (previousUrl && previousUrl.startsWith("blob:")) URL.revokeObjectURL(previousUrl);
  };
  probe.onerror = () => {
    URL.revokeObjectURL(nextUrl);
    showcaseUploadStatus.textContent = "That image could not be opened.";
  };
  probe.src = nextUrl;
}

function removeShowcaseImage() {
  const previousUrl = showcaseBoards[0].querySelector(".board-artwork").getAttribute("src");
  showcaseBoards.forEach((board) => {
    const artwork = board.querySelector(".board-artwork");
    artwork.removeAttribute("src");
    artwork.hidden = true;
  });
  hasImage = false;
  syncShowcaseImageState();
  showcaseUploadStatus.textContent = "No poster uploaded";
  if (previousUrl && previousUrl.startsWith("blob:")) URL.revokeObjectURL(previousUrl);
}

function getKeyColor(imageData, width, height) {
  const colors = [];
  const sample = (x, y) => {
    const offset = (y * width + x) * 4;
    const red = imageData.data[offset];
    const green = imageData.data[offset + 1];
    const blue = imageData.data[offset + 2];
    if (green > 35 && green > red + SHOWCASE_CONFIG.key.greenMargin && green > blue + SHOWCASE_CONFIG.key.greenMargin) {
      colors.push([red, green, blue]);
    }
  };

  const step = Math.max(1, Math.floor(Math.min(width, height) / 192));
  for (let x = 0; x < width; x += step) {
    sample(x, 0);
    sample(x, height - 1);
  }
  for (let y = 0; y < height; y += step) {
    sample(0, y);
    sample(width - 1, y);
  }
  sample(0, 0);
  sample(width - 1, 0);
  sample(0, height - 1);
  sample(width - 1, height - 1);

  const median = (values) => {
    values.sort((first, second) => first - second);
    return values[Math.floor(values.length / 2)];
  };
  if (!colors.length) {
    const [red, green, blue] = SHOWCASE_CONFIG.key.fallback;
    return { red, green, blue };
  }
  return {
    red: median(colors.map((color) => color[0])),
    green: median(colors.map((color) => color[1])),
    blue: median(colors.map((color) => color[2]))
  };
}

function toHSV(red, green, blue) {
  const channels = [red, green, blue].map((value) => value / 255);
  const maximum = Math.max(...channels);
  const minimum = Math.min(...channels);
  const delta = maximum - minimum;
  let hue = 0;
  if (delta) {
    if (maximum === channels[0]) hue = 60 * (((channels[1] - channels[2]) / delta) % 6);
    else if (maximum === channels[1]) hue = 60 * ((channels[2] - channels[0]) / delta + 2);
    else hue = 60 * ((channels[0] - channels[1]) / delta + 4);
  }
  if (hue < 0) hue += 360;
  return { hue, saturation: maximum ? delta / maximum : 0, value: maximum };
}

function erodeAndFeatherAlpha(imageData, width, height) {
  const count = width * height;
  const original = new Uint8Array(count);
  const eroded = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) original[index] = imageData.data[index * 4 + 3];

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let minimum = 255;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          minimum = Math.min(minimum, nx < 0 || nx >= width || ny < 0 || ny >= height
            ? 0
            : original[ny * width + nx]);
        }
      }
      eroded[y * width + x] = minimum;
    }
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let total = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) total += eroded[ny * width + nx];
        }
      }
      const index = y * width + x;
      if (!original[index]) {
        imageData.data[index * 4 + 3] = 0;
        continue;
      }
      const feathered = total / 9;
      imageData.data[index * 4 + 3] = Math.round(feathered * 0.75 + original[index] * 0.25);
    }
  }
}

function removeSmallOpaqueSpecks(imageData, width, height) {
  const count = width * height;
  const visited = new Uint8Array(count);
  const queue = new Int32Array(count);
  for (let start = 0; start < count; start += 1) {
    if (visited[start] || imageData.data[start * 4 + 3] < 230) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = Math.floor(index / width);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const next = ny * width + nx;
          if (!visited[next] && imageData.data[next * 4 + 3] >= 230) {
            visited[next] = 1;
            queue[tail++] = next;
          }
        }
      }
    }
    if (tail < SHOWCASE_CONFIG.key.speckArea) {
      for (let index = 0; index < tail; index += 1) {
        const offset = queue[index] * 4;
        imageData.data[offset] = 0;
        imageData.data[offset + 1] = 0;
        imageData.data[offset + 2] = 0;
        imageData.data[offset + 3] = 0;
      }
    }
  }
}

function removeGreenScreen(imageData, width, height, key, tolerance, softness) {
  const data = imageData.data;
  const keyColor = toHSV(key.red, key.green, key.blue);
  const count = width * height;
  const distances = new Float32Array(count);
  const candidates = new Uint8Array(count);
  const connected = new Uint8Array(count);
  const queue = new Int32Array(count);
  const low = tolerance;
  const high = tolerance + softness * SHOWCASE_CONFIG.key.rampPerSoftness;

  for (let index = 0; index < count; index += 1) {
    const offset = index * 4;
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    const color = toHSV(red, green, blue);
    const hueDistance = Math.abs(color.hue - keyColor.hue);
    const distance = Math.min(hueDistance, 360 - hueDistance)
      + Math.abs(color.saturation - keyColor.saturation) * 35
      + Math.abs(color.value - keyColor.value) * 8;
    distances[index] = distance;
    if (green > red + SHOWCASE_CONFIG.key.greenMargin && green > blue + SHOWCASE_CONFIG.key.greenMargin && distance <= high) candidates[index] = 1;
  }

  let head = 0;
  let tail = 0;
  const seed = (index) => {
    if (candidates[index] && !connected[index]) {
      connected[index] = 1;
      queue[tail++] = index;
    }
  };
  for (let x = 0; x < width; x += 1) {
    seed(x);
    seed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    seed(y * width);
    seed(y * width + width - 1);
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const y = Math.floor(index / width);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height) seed(ny * width + nx);
      }
    }
  }

  for (let index = 0; index < count; index += 1) {
    if (!connected[index]) continue;
    const offset = index * 4;
    const amount = Math.min(1, Math.max(0, (distances[index] - low) / (high - low)));
    const alpha = amount * amount * (3 - 2 * amount);
    if (alpha <= 0.001) {
      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
      data[offset + 3] = 0;
      continue;
    }

    const inverse = 1 - alpha;
    const red = Math.min(255, Math.max(0, (data[offset] - key.red * inverse) / alpha));
    const green = Math.min(255, Math.max(0, (data[offset + 1] - key.green * inverse) / alpha));
    const blue = Math.min(255, Math.max(0, (data[offset + 2] - key.blue * inverse) / alpha));
    data[offset] = red;
    data[offset + 1] = Math.min(green, Math.max(red, blue));
    data[offset + 2] = blue;
    data[offset + 3] = Math.round(data[offset + 3] * alpha);
  }

  erodeAndFeatherAlpha(imageData, width, height);
  for (let index = 0; index < count; index += 1) {
    const offset = index * 4;
    const alpha = data[offset + 3];
    if (alpha > 0 && alpha < 255) {
      data[offset + 1] = Math.min(data[offset + 1], Math.max(data[offset], data[offset + 2]));
    }
  }
  removeSmallOpaqueSpecks(imageData, width, height);
}

function despillCutoutEdges(imageData) {
  const data = imageData.data;
  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = data[offset + 3];
    if (alpha > 0 && alpha < 255) {
      data[offset + 1] = Math.min(data[offset + 1], Math.max(data[offset], data[offset + 2]));
    }
  }
}

function findVisibleBounds(imageData, width, height) {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (imageData.data[(y * width + x) * 4 + 3] < SHOWCASE_CONFIG.key.cropAlpha) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left || bottom < top) throw new Error("The template has no visible pixels after chroma-keying.");
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

function detectLargestBoardRegion(data, width, height, mode) {
  const count = width * height;
  const candidates = new Uint8Array(count);
  const visited = new Uint8Array(count);
  const queue = new Int32Array(count);
  for (let index = 0; index < count; index += 1) {
    const offset = index * 4;
    const color = toHSV(data[offset], data[offset + 1], data[offset + 2]);
    candidates[index] = mode === "yellow"
      ? Number(color.hue >= 32 && color.hue <= 68 && color.saturation > 0.55 && color.value > 0.55)
      : Number(color.saturation < 0.22 && color.value > 0.60);
  }

  let largest = new Int32Array(0);
  for (let start = 0; start < count; start += 1) {
    if (!candidates[start] || visited[start]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = Math.floor(index / width);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const next = ny * width + nx;
          if (candidates[next] && !visited[next]) {
            visited[next] = 1;
            queue[tail++] = next;
          }
        }
      }
    }
    if (tail > largest.length) largest = queue.slice(0, tail);
  }
  if (!largest.length) return null;

  const xCounts = new Uint32Array(width);
  const yCounts = new Uint32Array(height);
  largest.forEach((index) => {
    xCounts[index % width] += 1;
    yCounts[Math.floor(index / width)] += 1;
  });
  const quantile = (counts, fraction) => {
    const target = Math.floor((largest.length - 1) * fraction);
    let total = 0;
    for (let position = 0; position < counts.length; position += 1) {
      total += counts[position];
      if (total > target) return position;
    }
    return counts.length - 1;
  };
  const trim = mode === "neutral" ? SHOWCASE_CONFIG.layouts.roadside.boardTrim : { left: 0, right: 1, top: 0, bottom: 1 };
  const left = quantile(xCounts, trim.left);
  const right = quantile(xCounts, trim.right);
  const top = quantile(yCounts, trim.top);
  const bottom = quantile(yCounts, trim.bottom);
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

function drawSharpCanvas(canvas, source) {
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const ratio = Math.max(1, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.round(bounds.width * ratio));
  const height = Math.max(1, Math.round(bounds.height * ratio));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create a high-resolution showcase canvas.");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.clearRect(0, 0, width, height);
  context.drawImage(source, 0, 0, source.width, source.height, 0, 0, width, height);
}

function renderShowcaseCanvases() {
  showcaseCanvasSources.forEach((source, canvas) => drawSharpCanvas(canvas, source));
}

function buildWheelLayers(rig, cleanCanvas, crop) {
  const width = cleanCanvas.width;
  const height = cleanCanvas.height;
  const wheelCanvases = new Map(Array.from(rig.querySelectorAll(".showcase-wheel"), (wheel) => [wheel.dataset.wheel, wheel]));
  const bodyCanvas = document.createElement("canvas");
  bodyCanvas.width = width;
  bodyCanvas.height = height;
  const bodyContext = bodyCanvas.getContext("2d");
  if (!bodyContext) throw new Error("Unable to create a vehicle body canvas.");
  bodyContext.drawImage(cleanCanvas, 0, 0);

  SHOWCASE_CONFIG.layouts[rig.dataset.template].wheels.forEach(({ id, x: sourceX, y: sourceY, radius }) => {
    const wheel = wheelCanvases.get(id);
    if (!wheel) return;
    const x = sourceX - crop.left;
    const y = sourceY - crop.top;
    const diameter = Math.ceil(radius * 2);
    const wheelSource = document.createElement("canvas");
    wheelSource.width = diameter;
    wheelSource.height = diameter;
    const context = wheelSource.getContext("2d");
    if (!context) throw new Error(`Unable to create the ${wheel.dataset.wheel} wheel layer.`);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    wheel.width = diameter;
    wheel.height = diameter;
    context.drawImage(cleanCanvas, x - radius, y - radius, radius * 2, radius * 2, 0, 0, diameter, diameter);
    context.globalCompositeOperation = "destination-in";
    context.beginPath();
    context.arc(diameter / 2, diameter / 2, radius, 0, Math.PI * 2);
    context.fill();
    context.globalCompositeOperation = "source-over";
    wheel.style.left = `${((x - radius) / width) * 100}%`;
    wheel.style.top = `${((y - radius) / height) * 100}%`;
    wheel.style.width = `${((radius * 2) / width) * 100}%`;
    showcaseCanvasSources.set(wheel, wheelSource);

    const holeRadius = radius * 0.94;
    bodyContext.globalCompositeOperation = "destination-out";
    bodyContext.beginPath();
    bodyContext.arc(x, y, holeRadius, 0, Math.PI * 2);
    bodyContext.fill();
    bodyContext.globalCompositeOperation = "source-over";
  });

  return bodyCanvas;
}

function createFallbackSvg(templateCanvas) {
  const template = templateCanvas.closest(".showcase-rig").dataset.template;
  if (template === "auto") {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1408" height="768" viewBox="0 0 1408 768">
      <g fill="#111416" stroke="#303436" stroke-width="16"><circle cx="282" cy="606" r="68"/><circle cx="919" cy="606" r="69"/></g>
      <g fill="none" stroke="#aab0b1" stroke-width="8"><circle cx="282" cy="606" r="42"/><circle cx="919" cy="606" r="43"/></g>
      <path fill="#171a1b" stroke="#090b0c" stroke-width="18" d="M150 548h54l48-193q12-43 58-55l158-34 74-89q28-34 75-34h202q58 0 94 44l110 130 155 25q51 9 63 58l17 130-64 23H990q-8-115-71-115t-72 115H354q-8-115-72-115t-72 115h-60z"/>
      <path fill="#53646a" stroke="#090b0c" stroke-width="14" d="m370 314 112-25 64-77q18-22 49-22h77v129H346zM694 190h124q34 0 59 30l81 99H694z"/>
      <path fill="#111416" d="M560 112h92v-43q0-15 16-15h38q16 0 16 15v43h83v-44q0-15 16-15h38q16 0 16 15v44h54v28H560z"/>
      <path fill="#e5c546" d="M1035 433h68v39h-68z"/><path fill="#f3f0d7" d="M157 422h41v25h-41z"/>
    </svg>`;
  }
  if (template === "cycle") {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1029" height="768" viewBox="0 0 1029 768">
      <g fill="#111416" stroke="#343839" stroke-width="15"><circle cx="172" cy="553" r="91"/><circle cx="751" cy="554" r="99"/></g>
      <g fill="none" stroke="#adb4b5" stroke-width="5"><circle cx="172" cy="553" r="67"/><circle cx="751" cy="554" r="74"/></g>
      <g stroke="#adb4b5" stroke-width="3">${Array.from({ length: 12 }, (_, i) => { const angle = i * Math.PI / 6; return `<path d="M172 553L${172 + Math.cos(angle) * 67} ${553 + Math.sin(angle) * 67}M751 554L${751 + Math.cos(angle) * 74} ${554 + Math.sin(angle) * 74}"/>`; }).join("")}</g>
      <g fill="none" stroke="#24292a" stroke-width="21" stroke-linecap="round" stroke-linejoin="round"><path d="M172 553 341 378l128 175H172l147-5 22-175m0 0h165l-37 180m-128-180 28-83h92m-92 0-72-34m72 34 31-37"/><path d="M477 553 597 504 751 554M575 505l19-244h187v293"/></g>
      <path fill="#222728" stroke="#080a0b" stroke-width="18" d="M292 383h99v-24q0-20 20-20h75q20 0 20 20v24h102v32H292z"/>
      <path fill="#343839" d="M271 553h519v30H271z"/><path fill="#ddd" d="M445 247h48v13h-48z"/>
    </svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1029" height="768" viewBox="0 0 1029 768">
    <path fill="#51504a" stroke="#242522" stroke-width="18" d="M479 446h71v322h-71z"/>
    <path fill="none" stroke="#454640" stroke-width="18" d="m514 455-159 218h42l117-142 119 142h42z"/>
    <rect x="105" y="130" width="819" height="365" rx="8" fill="#403f3a" stroke="#22231f" stroke-width="24"/>
    <g fill="#32332f" stroke="#20211e" stroke-width="10"><path d="M196 113v-36h22v36zm185 0V60h22v53zm185 0V44h22v69zm185 0V60h22v53zm128 0V77h22v36z"/></g>
    <g fill="#fff3c4"><rect x="176" y="55" width="68" height="26" rx="8"/><rect x="360" y="38" width="68" height="26" rx="8"/><rect x="545" y="22" width="68" height="26" rx="8"/><rect x="729" y="38" width="68" height="26" rx="8"/><rect x="856" y="55" width="68" height="26" rx="8"/></g>
  </svg>`;
}

function layoutShowcaseRigs() {
  const stage = showcaseStage.getBoundingClientRect();
  if (!stage.width || !stage.height) return;
  templateCanvases.forEach((templateCanvas) => {
    const cached = showcaseRawTemplates.get(templateCanvas);
    if (!cached || !cached.crop) return;
    const layout = SHOWCASE_CONFIG.layouts[templateCanvas.closest(".showcase-rig").dataset.template];
    const rig = templateCanvas.closest(".showcase-rig");
    const height = stage.height * layout.scale;
    const width = height * (cached.crop.width / cached.crop.height);
    rig.style.width = `${width}px`;
    rig.style.height = `${height}px`;
    rig.style.left = `${stage.width * layout.x}px`;
    rig.style.top = `${stage.height * layout.groundY - height}px`;
    rig.style.bottom = "auto";
    rig.style.aspectRatio = `${cached.crop.width} / ${cached.crop.height}`;
    rig.style.setProperty("--wheel-direction", layout.direction < 0 ? "reverse" : "normal");
    const board = rig.querySelector(".showcase-board");
    board.style.left = `${layout.board.left * 100}%`;
    board.style.top = `${layout.board.top * 100}%`;
    board.style.width = `${layout.board.width * 100}%`;
    board.style.height = `${layout.board.height * 100}%`;
  });
}

function processShowcaseTemplate(templateCanvas, detectBoard = false) {
  const cached = showcaseRawTemplates.get(templateCanvas);
  if (!cached) return;
  if (cached.readbackBlocked) {
    const rig = templateCanvas.closest(".showcase-rig");
    templateCanvas.width = cached.width;
    templateCanvas.height = cached.height;
    showcaseCanvasSources.set(templateCanvas, buildWheelLayers(rig, cached.sourceCanvas, cached.crop));
    layoutShowcaseRigs();
    renderShowcaseCanvases();
    return;
  }
  const { width, height, data: rawData, isFallback, isCutout } = cached;
  const keyedCanvas = document.createElement("canvas");
  keyedCanvas.width = width;
  keyedCanvas.height = height;
  const keyedContext = keyedCanvas.getContext("2d", { willReadFrequently: true });
  if (!keyedContext) throw new Error("Unable to create a template canvas.");
  const cleanData = keyedContext.createImageData(width, height);
  cleanData.data.set(rawData);
  if (!isFallback && isCutout) {
    despillCutoutEdges(cleanData);
  } else if (!isFallback) {
    const key = getKeyColor(cleanData, width, height);
    removeGreenScreen(cleanData, width, height, key, Number(showcaseToleranceInput.value), Number(showcaseSoftnessInput.value));
  }
  const crop = findVisibleBounds(cleanData, width, height);
  if (detectBoard && !isFallback && SHOWCASE_CONFIG.autoDetectBoardRects) {
    const layout = SHOWCASE_CONFIG.layouts[templateCanvas.closest(".showcase-rig").dataset.template];
    const detected = detectLargestBoardRegion(rawData, width, height, layout.boardDetection);
    if (detected) {
      layout.board = {
        left: (detected.left - crop.left) / crop.width,
        top: (detected.top - crop.top) / crop.height,
        width: detected.width / crop.width,
        height: detected.height / crop.height
      };
    }
  }
  cached.crop = crop;
  keyedContext.putImageData(cleanData, 0, 0);

  const croppedData = keyedContext.getImageData(crop.left, crop.top, crop.width, crop.height);
  const croppedCanvas = document.createElement("canvas");
  croppedCanvas.width = crop.width;
  croppedCanvas.height = crop.height;
  const croppedContext = croppedCanvas.getContext("2d");
  if (!croppedContext) throw new Error("Unable to create the cropped template canvas.");
  croppedContext.putImageData(croppedData, 0, 0);
  templateCanvas.width = crop.width;
  templateCanvas.height = crop.height;
  const rig = templateCanvas.closest(".showcase-rig");
  showcaseCanvasSources.set(templateCanvas, buildWheelLayers(rig, croppedCanvas, crop));
  layoutShowcaseRigs();
  renderShowcaseCanvases();
}

function cacheTemplateImage(templateCanvas, image, isFallback, isCutout = false) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = width;
  sourceCanvas.height = height;
  const sourceContext = sourceCanvas.getContext("2d", { willReadFrequently: true });
  if (!sourceContext) throw new Error("Canvas is unavailable for the showcase template.");
  sourceContext.drawImage(image, 0, 0, width, height);
  let rawData;
  try {
    rawData = sourceContext.getImageData(0, 0, width, height).data;
  } catch (error) {
    if (!isFallback && isCutout && error.name === "SecurityError") {
      showcaseRawTemplates.set(templateCanvas, {
        width,
        height,
        data: null,
        isFallback: false,
        isCutout: true,
        crop: { left: 0, top: 0, width, height },
        readbackBlocked: true,
        sourceCanvas
      });
      processShowcaseTemplate(templateCanvas);
      return;
    }
    throw error;
  }
  let hasTransparency = false;
  for (let offset = 3; offset < rawData.length; offset += 4) {
    if (rawData[offset] < 255) {
      hasTransparency = true;
      break;
    }
  }
  showcaseRawTemplates.set(templateCanvas, {
    width,
    height,
    data: new Uint8ClampedArray(rawData),
    isFallback,
    isCutout: isCutout && hasTransparency,
    crop: null
  });
  processShowcaseTemplate(templateCanvas, true);
}

function drawFallbackTemplate(templateCanvas) {
  return new Promise((resolve, reject) => {
    const fallback = new Image();
    fallback.onload = () => {
      try {
        cacheTemplateImage(templateCanvas, fallback, true);
        resolve();
      } catch (error) {
        reject(error);
      }
    };
    fallback.onerror = () => reject(new Error(`Built-in ${templateCanvas.closest(".showcase-rig").dataset.template} fallback could not be drawn.`));
    fallback.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(createFallbackSvg(templateCanvas))}`;
  });
}

function loadAndProcessTemplate(templateCanvas) {
  return new Promise((resolve, reject) => {
    const source = new Image();
    let settled = false;
    let loading = false;
    const useFallback = async (error) => {
      if (settled) return;
      settled = true;
      console.error(`Showcase source failed; using its built-in fallback: ${templateCanvas.dataset.templateSrc}`, error);
      try {
        await drawFallbackTemplate(templateCanvas);
        showcaseFallbackCount += 1;
        resolve();
      } catch (fallbackError) {
        reject(fallbackError);
      }
    };
    const handleLoad = async () => {
      if (settled || loading) return;
      loading = true;
      try {
        if (typeof source.decode === "function") await source.decode().catch(() => {});
        cacheTemplateImage(templateCanvas, source, false, true);
        settled = true;
        resolve();
      } catch (error) {
        settled = true;
        reject(error);
      }
    };
    source.onload = handleLoad;
    source.onerror = () => useFallback(new Error(`Could not load ${templateCanvas.dataset.templateSrc}.`));
    source.src = templateCanvas.dataset.templateSrc;
    if (source.complete && source.naturalWidth) handleLoad();
  });
}

function updateShowcaseFrame(elapsed) {
  const loopTime = elapsed % showcaseDuration;
  const stageIndex = Math.floor(loopTime / stageDuration);
  const phaseTime = loopTime - stageIndex * stageDuration;
  const transitionStart = stageDuration - transitionDuration;
  const transitioning = phaseTime >= transitionStart;
  const transitionProgress = transitioning ? (phaseTime - transitionStart) / transitionDuration : 0;
  const nextIndex = (stageIndex + 1) % stageOrder.length;
  const selectedIndex = transitioning && transitionProgress >= 0.5 ? nextIndex : stageIndex;
  const currentName = stageOrder[selectedIndex];
  showcaseLabel.textContent = stageLabels[currentName];

  showcaseScenes.forEach((scene, index) => {
    let opacity = index === stageIndex ? 1 : 0;
    let slide = 0;
    if (transitioning && index === stageIndex) {
      opacity = 1 - transitionProgress;
      slide = -4 * transitionProgress;
    } else if (transitioning && index === nextIndex) {
      opacity = transitionProgress;
      slide = 4 * (1 - transitionProgress);
    }
    scene.style.opacity = String(opacity);
    scene.style.transform = `translate3d(${slide}%, 0, 0)`;
    scene.setAttribute("aria-hidden", String(opacity < 0.5));

    const rig = scene.querySelector(".showcase-rig");
    const layout = SHOWCASE_CONFIG.layouts[stageOrder[index]];
    const progress = phaseTime / stageDuration;
    const travel = index === stageIndex
      ? progress * layout.travel * layout.direction * showcaseStage.clientWidth
      : 0;
    rig.style.transform = `translate3d(${travel}px, 0, 0)`;
  });

  document.querySelectorAll("[data-showcase-select]").forEach((button) => {
    const selected = button.dataset.showcaseSelect === currentName;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function runShowcaseFrame(now) {
  const elapsedSinceFrame = Math.min(now - showcaseLastFrame, 100);
  showcaseLastFrame = now;
  if (!showcasePaused) {
    showcaseElapsed = (showcaseElapsed + elapsedSinceFrame) % showcaseDuration;
    updateShowcaseFrame(showcaseElapsed);
    showcaseFrame = window.requestAnimationFrame(runShowcaseFrame);
  } else {
    showcaseFrame = 0;
  }
}

function resumeShowcase() {
  showcasePaused = false;
  showcaseStage.classList.remove("is-paused");
  showcasePauseButton.textContent = "Pause";
  showcasePauseButton.setAttribute("aria-pressed", "false");
  showcaseLastFrame = performance.now();
  if (!showcaseFrame) showcaseFrame = window.requestAnimationFrame(runShowcaseFrame);
}

function pauseShowcase() {
  showcasePaused = true;
  showcaseStage.classList.add("is-paused");
  showcasePauseButton.textContent = "Resume";
  showcasePauseButton.setAttribute("aria-pressed", "true");
  if (showcaseFrame) window.cancelAnimationFrame(showcaseFrame);
  showcaseFrame = 0;
}

showcaseHeadInput.addEventListener("input", updateShowcaseCopy);
showcaseOfferInput.addEventListener("input", updateShowcaseCopy);
showcasePhoneInput.addEventListener("input", updateShowcaseCopy);
showcaseMarqueeInput.addEventListener("change", updateShowcaseCopy);
showcaseColorHex.addEventListener("input", updateShowcaseColor);
showcaseColorPicker.addEventListener("input", () => applyShowcaseColor(showcaseColorPicker.value));
showcaseToleranceInput.addEventListener("input", updateShowcaseCutoutSettings);
showcaseSoftnessInput.addEventListener("input", updateShowcaseCutoutSettings);
showcaseRemoveImageButton.addEventListener("click", removeShowcaseImage);
showcaseCheckerboardInput.addEventListener("change", () => {
  showcaseStage.classList.toggle("is-checkerboard", showcaseCheckerboardInput.checked);
});
document.querySelectorAll("[data-ad-weight]").forEach((button) => {
  button.addEventListener("click", () => setShowcaseWeight(button.dataset.adWeight));
});
document.querySelectorAll("[data-brand-swatch]").forEach((swatch) => {
  swatch.addEventListener("click", () => applyShowcaseColor(swatch.dataset.brandSwatch));
});
document.querySelectorAll("[data-art-fit]").forEach((button) => {
  button.addEventListener("click", () => setArtworkFit(button.dataset.artFit));
});
document.querySelectorAll("[data-showcase-select]").forEach((button) => {
  button.addEventListener("click", () => {
    const index = stageOrder.indexOf(button.dataset.showcaseSelect);
    if (index < 0) return;
    showcaseElapsed = index * stageDuration;
    showcaseLastFrame = performance.now();
    updateShowcaseFrame(showcaseElapsed);
  });
});
showcasePauseButton.addEventListener("click", () => {
  if (showcasePaused) resumeShowcase();
  else pauseShowcase();
});
document.getElementById("showcase-controls").addEventListener("submit", (event) => event.preventDefault());

let showcaseResizeFrame = 0;
window.addEventListener("resize", () => {
  if (showcaseResizeFrame) window.cancelAnimationFrame(showcaseResizeFrame);
  showcaseResizeFrame = window.requestAnimationFrame(() => {
    showcaseResizeFrame = 0;
    try {
      layoutShowcaseRigs();
      renderShowcaseCanvases();
    } catch (error) {
      console.error("Showcase canvas resize failed:", error);
      showcaseStatus.hidden = false;
      showcaseStatus.textContent = "The preview could not be resized. Reload the page to try again.";
    }
  });
});

const showcaseUploadInput = document.getElementById("showcase-upload");
const showcaseDropzone = document.getElementById("showcase-dropzone");
showcaseUploadInput.addEventListener("change", () => setArtworkFile(showcaseUploadInput.files[0]));
showcaseDropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  showcaseDropzone.classList.add("is-dragging");
});
showcaseDropzone.addEventListener("dragleave", () => showcaseDropzone.classList.remove("is-dragging"));
showcaseDropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  showcaseDropzone.classList.remove("is-dragging");
  setArtworkFile(event.dataTransfer.files[0]);
});

Promise.all(templateCanvases.map(loadAndProcessTemplate)).then(() => {
  showcaseStatus.hidden = showcaseFallbackCount === 0;
  if (showcaseFallbackCount) {
    showcaseStatus.textContent = "A source template was unavailable; its built-in vehicle preview is shown.";
  }
}).catch((error) => {
  console.error("Vehicle showcase template processing failed:", error);
  showcaseStatus.hidden = false;
  showcaseStatus.textContent = "A preview image could not be processed. Check the template files.";
});

syncShowcaseImageState();
applyShowcaseColor(showcaseColorHex.value);
setShowcaseWeight("800");
setArtworkFit("cover");
updateShowcaseFrame(0);
if (showcasePaused) pauseShowcase();
else {
  showcaseLastFrame = performance.now();
  showcaseFrame = window.requestAnimationFrame(runShowcaseFrame);
}

const menuToggle = document.querySelector(".menu-toggle");
const navigation = document.getElementById("primary-navigation");

function closeNavigation() {
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.setAttribute("aria-label", "Open menu");
  navigation.classList.remove("open");
}

menuToggle.addEventListener("click", () => {
  const isExpanded = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!isExpanded));
  menuToggle.setAttribute("aria-label", isExpanded ? "Open menu" : "Close menu");
  navigation.classList.toggle("open", !isExpanded);
});

navigation.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeNavigation));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeNavigation();
});

document.querySelectorAll(".faq-item button").forEach((button) => {
  button.addEventListener("click", () => {
    const isExpanded = button.getAttribute("aria-expanded") === "true";
    const panel = document.getElementById(button.getAttribute("aria-controls"));
    button.setAttribute("aria-expanded", String(!isExpanded));
    panel.hidden = isExpanded;
  });
});

document.getElementById("current-year").textContent = String(new Date().getFullYear());

const revealElements = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.12 });
  revealElements.forEach((element) => revealObserver.observe(element));
} else {
  revealElements.forEach((element) => element.classList.add("is-visible"));
}

const inquiryForm = document.getElementById("inquiry-form");
const inquiryFormStatus = document.getElementById("inquiry-form-status");
if (!window.__odadsInquiryClientLoaded) inquiryForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!inquiryForm.reportValidity()) return;

  const submitButton = inquiryForm.querySelector(".form-submit");
  const buttonText = submitButton.firstChild.textContent;
  submitButton.disabled = true;
  submitButton.firstChild.textContent = "Sending inquiry ";
  inquiryFormStatus.textContent = "Sending your inquiry securely…";
  try {
    const formData = new FormData(inquiryForm);
    const response = await fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formData.get("name"),
        business: formData.get("business"),
        email: formData.get("email"),
        phone: formData.get("phone"),
        service: formData.get("service"),
        message: formData.get("message"),
        source: "website_form",
        referrer: document.referrer,
        form_started_at: Date.now() - 3_000
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Your inquiry could not be submitted.");
    inquiryForm.reset();
    inquiryFormStatus.textContent = "Your inquiry has been received. OD ADS will be in touch soon.";
    showToast("Thank you. Your campaign inquiry has been received.");
  } catch (error) {
    console.error("OD ADS inquiry submission failed:", error);
    inquiryFormStatus.textContent = "We couldn’t send your inquiry. Please call 8247447276 or email we.odads@gmail.com.";
    showToast("Inquiry not sent. Please use the phone or email contact details.");
  } finally {
    submitButton.disabled = false;
    submitButton.firstChild.textContent = buttonText;
  }
});
