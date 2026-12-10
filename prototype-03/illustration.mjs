const assetRoot = new URL("./assets/character/", import.meta.url);
const idleRoot = new URL("phase4/idle/cloth/web/", assetRoot);
const gestureRoot = new URL("phase4/gestures/web/", assetRoot);
const poseRoot = new URL("phase3b-2/key-poses/poses/", assetRoot);
const runningRoot = new URL("./art/run/", import.meta.url);
const poseNames = ["T02-00", "T02-01", "T02-A"];
const frameMs = 40;
const modulo = (n, length) => ((n % length) + length) % length;

async function readJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return response.json();
}

async function loadImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

// Phase 3B poses are opaque review illustrations. Composite them over the
// landscape by clearing their flat paper color, while keeping source files intact.
function compositePose(image, name) {
  const surface = document.createElement("canvas");
  surface.height = 360;
  surface.width = Math.round(image.width * surface.height / image.height);
  const context = surface.getContext("2d", {willReadFrequently: true});
  const {width, height} = surface;
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);
  const channels = pixels.data;
  const paper = [channels[0], channels[1], channels[2]];
  const queue = new Uint32Array(width * height);
  let head = 0;
  let tail = 0;

  function clearPaper(x, y) {
    const index = y * width + x;
    const offset = index * 4;
    if (!channels[offset + 3]) return;
    const distance = Math.max(Math.abs(paper[0] - channels[offset]),
      Math.abs(paper[1] - channels[offset + 1]), Math.abs(paper[2] - channels[offset + 2]));
    if (distance > 28) return;
    channels[offset + 3] = 0;
    queue[tail++] = index;
  }
  for (let x = 0; x < width; x++) {
    clearPaper(x, 0);
    clearPaper(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    clearPaper(0, y);
    clearPaper(width - 1, y);
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const y = Math.floor(index / width);
    if (x > 0) clearPaper(x - 1, y);
    if (x < width - 1) clearPaper(x + 1, y);
    if (y > 0) clearPaper(x, y - 1);
    if (y < height - 1) clearPaper(x, y + 1);
  }

  let left = width, right = 0, top = height, bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      // The reference has a light gray horizontal line below the feet.
      if (y > .80 * height && channels[at] > 207 &&
          channels[at] - channels[at + 2] < 34) channels[at + 3] = 0;
      if (!channels[at + 3]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  context.putImageData(pixels, 0, 0);

  const roleHeight = name === "T02-01" ? 337 : 365;
  const scaledWidth = (right - left) * roleHeight / (bottom - top);
  return {
    surface,
    crop: [left, top, right - left, bottom - top],
    target: [(256 - scaledWidth) / 2, 377 - roleHeight, scaledWidth, roleHeight]
  };
}

export async function loadIllustration(landscape, sprite) {
  const [background, cycle, gestures, running] = await Promise.all([
    loadImage(new URL("./art/woodland.webp", import.meta.url)),
    readJson(new URL("cycle.json", idleRoot)),
    readJson(new URL("gestures.json", gestureRoot)),
    readJson(new URL("frames.json", runningRoot))
  ]);
  const tileUrl = (tile, root) => new URL(tile.url, root).href;
  const idleUrls = [...cycle.frames, ...Object.values(gestures.blinkPhases)].map(tile => tileUrl(tile, idleRoot));
  const gestureUrls = Object.values(gestures.gestures).flat().map(tile => tileUrl(tile, gestureRoot));
  const urls = [...new Set([...idleUrls, ...gestureUrls])];
  const [images, poses, runs] = await Promise.all([
    Promise.all(urls.map(async url => [url, await loadImage(url)])),
    Promise.all(poseNames.map(async name => [name, compositePose(await loadImage(new URL(`${name}.webp`, poseRoot)), name)])),
    Promise.all([...Object.keys(running.clips), "walk"].map(async name => [name, await loadImage(new URL(`${name}.webp`, runningRoot))]))
  ]).then(groups => groups.map(entries => new Map(entries)));
  const sceneContext = landscape.getContext("2d", {alpha: false});
  const spriteContext = sprite.getContext("2d");
  const foreground = document.createElement("canvas");
  const nextLand = document.createElement("canvas");
  const maskedLand = document.createElement("canvas");
  const mask = maskedLand.getContext("2d");
  const previous = document.createElement("canvas");
  previous.width = sprite.width;
  previous.height = sprite.height;
  const previousContext = previous.getContext("2d");
  let painted;
  let runStyle = "current";
  let comparison = new Map();
  const idleCount = cycle.frames.length;

  function drawTile(tile, root) {
    if (painted === tile) return;
    painted = tile;
    spriteContext.clearRect(0, 0, 256, 384);
    spriteContext.drawImage(images.get(tileUrl(tile, root)), tile.x, tile.y, 256, 384, 0, 0, 256, 384);
  }

  function drawRunSheet(sheet, key, frame, scale, blend, previousAlpha = 1 - blend) {
    const signature = `${key}/${frame}/${scale}/${blend}`;
    if (painted === signature) return false;
    painted = signature;
    const column = frame % running.columns;
    const row = Math.floor(frame / running.columns);
    spriteContext.clearRect(0, 0, 256, 384);
    if (previousAlpha > 0) {
      spriteContext.globalAlpha = previousAlpha;
      spriteContext.drawImage(previous, 0, 0);
    }
    spriteContext.globalAlpha = blend;
    spriteContext.drawImage(sheet, column * 256, row * 384, 256, 384,
      128 * (1 - scale), 0, 256 * scale, 384);
    spriteContext.globalAlpha = 1;
    return true;
  }

  function paintLand(canvas, left, right) {
    const {width, height} = landscape;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = canvas.getContext("2d", {alpha: false});
    // The cut points match the near-bank edges in the source illustration.
    const source = [0, .311, .688, 1];
    const target = [0, left, right, 1];
    for (let i = 0; i < 3; i++) {
      context.drawImage(background,
        source[i] * background.width, 0, (source[i + 1] - source[i]) * background.width, background.height,
        target[i] * width, 0, (target[i + 1] - target[i]) * width, height);
    }
  }

  return {
    running,
    async prepareRunStyle(style) {
      if (style === runStyle) return () => {};
      const sheets = style === "current" ? [] : await Promise.all(
        ["start", "loop", "stop"].map(async name =>
          [name, await loadImage(new URL(`${style}-${name}.webp`, runningRoot))]));
      return () => {
        runStyle = style;
        comparison = new Map(sheets);
      };
    },
    savePose() {
      previousContext.clearRect(0, 0, 256, 384);
      previousContext.drawImage(sprite, 0, 0);
    },
    paintRun(clip, frame, scale = 1, blend = 1) {
      drawRunSheet(comparison.get(clip) ?? runs.get(clip), `${runStyle}/${clip}`, frame, scale, blend);
    },
    paintWalk(frame, scale, blend, settle) {
      const resting = Math.min(1, settle);
      const paintedFrame = drawRunSheet(runs.get("walk"), `walk/${resting}`, frame, scale, blend * (1 - resting), 1 - blend);
      if (paintedFrame && resting > 0) {
        const tile = cycle.frames[0];
        spriteContext.globalAlpha = resting;
        spriteContext.drawImage(images.get(tileUrl(tile, idleRoot)), tile.x, tile.y, 256, 384, 0, 0, 256, 384);
        spriteContext.globalAlpha = 1;
      }
    },
    paintScene(left, right) {
      const pixels = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.round(landscape.clientWidth * pixels);
      const height = Math.round(landscape.clientHeight * pixels);
      if (landscape.width !== width || landscape.height !== height) {
        landscape.width = width;
        landscape.height = height;
      }
      paintLand(foreground, left, right);
      sceneContext.drawImage(foreground, 0, 0);
    },
    prepareJourney(left, right) {
      paintLand(nextLand, left, right);
      maskedLand.width = landscape.width;
      maskedLand.height = landscape.height;
    },
    paintJourney(pan, offset) {
      const {width, height} = landscape;
      if (pan <= 0) return;
      if (pan >= offset) {
        sceneContext.drawImage(nextLand, 0, 0);
        return;
      }
      // Move both river panels as scenery. Blend only their shared bank strip.
      sceneContext.drawImage(foreground, -pan * width, 0);
      const overlap = 1 - offset;
      const edge = overlap * (1 - pan / offset);
      const feather = Math.min(.065, overlap * .40);
      const start = Math.max(0, edge - feather) * width;
      const end = Math.min(overlap, edge + feather) * width;
      mask.globalCompositeOperation = "copy";
      mask.drawImage(nextLand, 0, 0);
      mask.globalCompositeOperation = "destination-in";
      const blend = mask.createLinearGradient(start, 0, end, 0);
      blend.addColorStop(0, "transparent");
      blend.addColorStop(1, "black");
      mask.fillStyle = blend;
      mask.fillRect(0, 0, width, height);
      sceneContext.drawImage(maskedLand, (offset - pan) * width, 0);
    },
    paintIdle(elapsed, gestureIndex, simple) {
      const frame = simple ? 0 : Math.floor(elapsed / frameMs);
      const gesture = gestures.gestures[gestureIndex % 2 ? "g02" : "g01"];
      const entry = 3 * idleCount + gestures.entryPhase;
      const local = frame - entry;
      if (local >= 0 && local < gesture.length) {
        drawTile(gesture[local], gestureRoot);
        return;
      }
      const phase = modulo(frame, idleCount);
      const blink = frame > 0 && (Math.floor(frame / idleCount) % 3 === 2) && gestures.blinkPhases[phase];
      drawTile(blink || cycle.frames[phase], idleRoot);
    },
    paintPose(name) {
      const pose = poses.get(name);
      if (painted === pose) return;
      painted = pose;
      spriteContext.clearRect(0, 0, 256, 384);
      spriteContext.drawImage(pose.surface, ...pose.crop, ...pose.target);
    }
  };
}
