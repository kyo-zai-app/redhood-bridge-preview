import {choicesFor, defaults, isComplete, lengths, makeDeck, totalLength, validate, widths} from "./lesson.mjs";
import {loadIllustration} from "./illustration.mjs";
import {crossingFrame, planCrossing} from "./crossing.mjs";

const $ = id => document.getElementById(id);
const book = $("book");
const scene = $("scene");
const tray = $("tray");
const placed = $("placed");
const dialog = $("settings");
const form = $("settings-form");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const unit = 38 / 1080;
const bankOffset = 59 / 1080;
const storageKey = "redhood-bridge-mode-2";
const plainCaption = "木を くみあわせて、はしを つくろう";
let settings = readSettings();
let illustration;
let crossingSteps;
let deck, questionIndex, width, left, right;
let parts = [];
let history = [];
let nextId = 0;
let drag;
let state = "loading";
let time = 0;
let lastTick;
let pageSwapped = false;
let audio;

function readSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (stored && !validate(stored)) {
      return {
        min: stored.min, max: stored.max,
        allowed: lengths.filter(length => stored.allowed.includes(length)),
        ...Object.fromEntries(["numbers", "divisions", "sound", "simple"].map(key =>
          [key, typeof stored[key] === "boolean" ? stored[key] : defaults[key]]))
      };
    }
  } catch (error) {
    console.debug("設定を読み込めませんでした", error);
  }
  return {...defaults};
}

const quietMotion = () => settings.simple || reducedMotion.matches;
const percent = fraction => `${fraction * 100}%`;

function tone(frequency, duration, volume, start, type = "sine", end = frequency) {
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  oscillator.frequency.exponentialRampToValueAtTime(end, start + duration);
  gain.gain.setValueAtTime(.001, start);
  gain.gain.linearRampToValueAtTime(volume, start + .008);
  gain.gain.exponentialRampToValueAtTime(.001, start + duration);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + .01);
}

function sound(kind) {
  if (!settings.sound) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    audio ??= new Audio();
    if (audio.state !== "running") audio.resume().catch(() => {});
    const t = audio.currentTime;
    if (kind === "wood" || kind === "complete") {
      tone(365, .12, .095, t, "triangle", 198);
      tone(806, .046, .037, t, "sine", 481);
    }
    if (kind === "complete") {
      [523.25, 659.25, 783.99].forEach((pitch, i) => {
        tone(pitch, .32, .063 - i * .01, t + .15 + .108 * i, "triangle");
      });
    }
    if (kind === "undo") tone(282, .09, .045, t, "triangle", 170);
  } catch (error) {
    console.debug("効果音を再生できませんでした", error);
  }
}

function setCharacter(x) {
  $("character").style.left = percent(x);
}

function renderProgress() {
  const progress = $("progress");
  const count = state === "celebrate" ? questionIndex + 1 : questionIndex;
  progress.setAttribute("aria-label", `${deck.length}問のうち${count}問できました`);
  progress.replaceChildren(...deck.map((_, i) => {
    const dot = document.createElement("span");
    if (i < count) dot.className = "done";
    else if (i === questionIndex) dot.className = "current";
    return dot;
  }));
}

function renderGuide() {
  const guide = $("guide");
  guide.style.left = percent(left);
  guide.style.width = percent(right - left);
  guide.replaceChildren(...(settings.divisions ? Array.from({length: width}, () => document.createElement("i")) : []));
  const label = $("width-label");
  label.hidden = !settings.numbers;
  const value = document.createElement("b");
  value.textContent = width;
  label.replaceChildren("かわの はば　", value);
}

function plank(length, overflow = 0) {
  const face = document.createElement("span");
  face.className = "plank";
  face.style.setProperty("--n", length);
  if (settings.numbers) {
    const digit = document.createElement("b");
    digit.textContent = length;
    face.append(digit);
  }
  if (overflow) {
    const end = document.createElement("span");
    end.className = "overhang";
    end.style.width = percent(overflow / length);
    face.append(end);
  }
  return face;
}

function partButton(length, partId, overflow = 0) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "part";
  btn.dataset.length = length;
  if (partId !== undefined) btn.dataset.partId = partId;
  btn.setAttribute("aria-label", partId === undefined ? `長さ ${length} の木を置く` : `長さ ${length} の木を戻す`);
  btn.append(plank(length, overflow));
  btn.addEventListener("pointerdown", startPointer);
  btn.addEventListener("pointermove", movePointer);
  btn.addEventListener("pointerup", finishPointer);
  btn.addEventListener("pointercancel", cancelPointer);
  btn.addEventListener("lostpointercapture", cancelPointer);
  btn.addEventListener("click", event => {
    if (!event.detail && state === "build") {
      activatePart(btn);
      const focus = partId === undefined ? btn : tray.querySelector(`[data-length="${length}"]`);
      if (focus && !focus.disabled) focus.focus({preventScroll: true});
      else if (state === "celebrate") $("skip").focus({preventScroll: true});
    }
  });
  return btn;
}

function refreshTrayArrows() {
  const back = $("tray-back");
  const forward = $("tray-forward");
  // Reserve the width of both arrows when scrolling is needed.
  const fullWidth = tray.parentElement.clientWidth;
  const contentWidth = [...tray.children].reduce((sum, btn) => sum + btn.offsetWidth, 0)
    + Math.max(0, tray.children.length - 1) * 9 + 8;
  back.hidden = forward.hidden = contentWidth <= fullWidth;
  back.disabled = state !== "build" || tray.scrollLeft < 2;
  forward.disabled = state !== "build" || tray.scrollLeft + tray.clientWidth >= tray.scrollWidth - 2;
}

function renderTray(resetScroll) {
  const scroll = tray.scrollLeft;
  tray.replaceChildren(...choicesFor(width, settings.allowed).map(length => {
    const button = partButton(length);
    const amount = `calc(${length} * var(--tile-unit))`;
    button.style.width = amount;
    button.firstElementChild.style.width = amount;
    return button;
  }));
  tray.scrollLeft = resetScroll ? 0 : scroll;
  refreshTrayArrows();
}

function renderParts(newId) {
  let sum = 0;
  placed.replaceChildren(...parts.map(({length, id}) => {
    const over = Math.min(length, Math.max(0, sum + length - width));
    const button = partButton(length, id, over);
    button.style.left = percent(left + sum * unit);
    button.style.width = percent(length * unit);
    if (over) button.classList.add("overflow-part");
    if (id === newId) button.classList.add("new");
    sum += length;
    return button;
  }));
  const building = state === "build";
  $("undo").disabled = !building || !history.length;
  $("clear").disabled = !building || !parts.length;
  for (const button of placed.children) button.disabled = !building;
  for (const button of tray.children) button.disabled = !building || sum > width;
  $("settings-button").disabled = !building;
  $("skip").hidden = state !== "celebrate";
  refreshTrayArrows();
}

function resize() {
  if (!illustration) return;
  book.style.setProperty("--tile-unit", `${scene.clientWidth * unit}px`);
  illustration.paintScene(left, right);
  refreshTrayArrows();
}

function setupQuestion(interactive = true) {
  state = interactive ? "build" : "turn";
  width = deck[questionIndex];
  left = .5 - width * unit / 2;
  right = .5 + width * unit / 2;
  parts = [];
  history = [];
  nextId = 0;
  if (interactive) time = 0;
  book.classList.toggle("no-divisions", !settings.divisions);
  book.classList.toggle("simple", quietMotion());
  $("caption").textContent = plainCaption;
  $("sparkles").hidden = true;
  renderProgress();
  renderGuide();
  resize();
  renderTray(true);
  renderParts();
  illustration.paintIdle(0, 0, true);
  setCharacter(left - bankOffset);
}

function changeParts(next, newId) {
  history.push(parts);
  parts = next;
  if (isComplete(width, parts)) {
    const distance = (right - left + 2 * bankOffset) * scene.clientWidth;
    crossingSteps = planCrossing(distance, $("sprite").clientWidth, illustration.running);
    illustration.savePose();
    state = "celebrate";
    time = 0;
    $("caption").textContent = "ぴったり！";
    renderProgress();
    sound("complete");
  } else {
    sound(newId === undefined ? "undo" : "wood");
  }
  renderParts(newId);
}

function activatePart(button) {
  const {length, partId} = button.dataset;
  if (partId !== undefined) {
    changeParts(parts.filter(part => part.id !== Number(partId)));
  } else if (totalLength(parts) < width) {
    const id = nextId++;
    changeParts([...parts, {id, length: Number(length)}], id);
  }
}

function startPointer(event) {
  if (state !== "build" || drag || event.button !== 0 || !event.isPrimary) return;
  const button = event.currentTarget;
  drag = {
    pointer: event.pointerId, button,
    partId: button.dataset.partId === undefined ? undefined : Number(button.dataset.partId),
    length: Number(button.dataset.length), x: event.clientX, y: event.clientY
  };
  button.setPointerCapture(event.pointerId);
}

function targetJoin(pointX, pointY, current) {
  const bounds = scene.getBoundingClientRect();
  const guide = $("guide").getBoundingClientRect();
  if (pointY < guide.top - 60 || pointY > guide.bottom + 30) return undefined;
  const tileWidth = bounds.width * unit;
  const desiredLeft = (pointX - bounds.left - current.length * tileWidth / 2) / bounds.width;
  const other = parts.filter(part => part.id !== current.partId);
  const joins = [left];
  for (const part of other) joins.push(joins.at(-1) + part.length * unit);
  let closest;
  let distance = Infinity;
  for (let at = 0; at < joins.length; at++) {
    if (joins[at] >= right - 1e-8) continue;
    const d = Math.abs(desiredLeft - joins[at]);
    if (d < distance) {
      closest = at;
      distance = d;
    }
  }
  if (distance > Math.max(1.4, current.length / 2 + .25) * unit) return undefined;
  return {index: closest, x: joins[closest], other};
}

function movePointer(event) {
  if (drag?.pointer !== event.pointerId) return;
  if (!drag.proxy) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
    drag.proxy = document.createElement("div");
    drag.proxy.className = "drag-proxy";
    if (!settings.divisions) drag.proxy.classList.add("no-divisions");
    drag.proxy.setAttribute("aria-hidden", "true");
    const face = drag.button.firstElementChild;
    drag.proxy.style.width = `${scene.clientWidth * unit * drag.length}px`;
    drag.proxy.style.setProperty("--drag-height", `${face.offsetHeight}px`);
    drag.proxy.style.setProperty("--drag-type", face.firstElementChild ? getComputedStyle(face.firstElementChild).fontSize : "1rem");
    drag.proxy.append(plank(drag.length));
    drag.button.classList.add("dragging-source");
    document.body.append(drag.proxy);
  }
  drag.proxy.style.left = `${event.clientX}px`;
  drag.proxy.style.top = `${event.clientY}px`;
  const join = targetJoin(event.clientX, event.clientY, drag);
  const preview = $("snap-preview");
  preview.hidden = !join;
  if (join) {
    preview.style.left = percent(join.x);
    preview.style.width = percent(drag.length * unit);
  }
}

function endDrag() {
  if (!drag) return;
  const ended = drag;
  drag = undefined;
  ended.proxy?.remove();
  ended.button.classList.remove("dragging-source");
  $("snap-preview").hidden = true;
  if (ended.button.hasPointerCapture(ended.pointer)) ended.button.releasePointerCapture(ended.pointer);
  return ended;
}

function finishPointer(event) {
  if (drag?.pointer !== event.pointerId) return;
  const ended = endDrag();
  if (state !== "build") return;
  if (!ended.proxy) {
    const bounds = ended.button.getBoundingClientRect();
    if (event.clientX >= bounds.left && event.clientX <= bounds.right &&
        event.clientY >= bounds.top && event.clientY <= bounds.bottom) activatePart(ended.button);
    return;
  }
  const join = targetJoin(event.clientX, event.clientY, ended);
  if (join) {
    const id = ended.partId ?? nextId++;
    join.other.splice(join.index, 0, {id, length: ended.length});
    if (join.other.some((part, i) => part.id !== parts[i]?.id)) changeParts(join.other, id);
  } else if (ended.partId !== undefined) {
    const bounds = tray.parentElement.getBoundingClientRect();
    if (event.clientX >= bounds.left && event.clientX <= bounds.right &&
        event.clientY >= bounds.top && event.clientY <= bounds.bottom) activatePart(ended.button);
  }
}

function cancelPointer(event) {
  if (drag?.pointer === event.pointerId) endDrag();
}

function nextQuestion() {
  if (state !== "celebrate") return;
  state = "turn";
  time = 0;
  pageSwapped = false;
  $("skip").hidden = true;
  $("sparkles").hidden = true;
  if (quietMotion()) {
    advanceDeck();
    setupQuestion();
    return;
  }
  book.classList.add("turning");
}

function advanceDeck() {
  questionIndex++;
  if (questionIndex >= deck.length) {
    deck = makeDeck(settings, width);
    questionIndex = 0;
  }
}

function paintCelebration() {
  const start = left - bankOffset;
  const finish = right + bankOffset;
  const short = quietMotion();
  const notice = short ? 210 : 570;
  const run = short ? 850 : crossingSteps * 190;
  const arrive = notice + run;
  const stop = short ? 120 : 290;
  const motion = illustration.running;
  const distance = (finish - start) * scene.clientWidth;
  const nominalDistance = (crossingSteps - motion.endOffset) * motion.stride / 1024 * $("sprite").clientWidth;
  const strideScale = distance / nominalDistance;
  if (time < notice) {
    setCharacter(start);
    const phase = Math.min(1, time / notice);
    illustration.paintRun("ready", Math.floor(phase * motion.samplesPerStep),
      1 + (strideScale - 1) * phase, Math.min(1, time / 145));
  } else if (time < arrive) {
    const fraction = (time - notice) / run;
    if (short) {
      setCharacter(start + (finish - start) * fraction);
      illustration.paintRun("loop", 2, strideScale);
    } else {
      const sample = crossingFrame(fraction, crossingSteps, motion);
      setCharacter(start + (finish - start) * sample.progress);
      illustration.paintRun(sample.clip, sample.frame, strideScale);
    }
  } else {
    setCharacter(finish);
    const rest = time - arrive;
    if (rest < stop * .60 && !short) {
      illustration.paintRun("stop", motion.clips.stop.length - 1,
        1 + (strideScale - 1) * (1 - rest / (stop * .60)));
    } else {
      illustration.paintPose(rest < stop ? "T02-00" : rest < stop + 160 ? "T02-01" : "T02-A");
    }
    if (rest >= stop + 160 && $("sparkles").hidden) {
      $("sparkles").style.left = percent(finish + .03);
      $("sparkles").hidden = false;
    }
    if (rest >= stop + (short ? 660 : 1260)) nextQuestion();
  }
}

function tick(now) {
  const delta = Math.min(75, now - (lastTick ?? now));
  lastTick = now;
  if (!dialog.open && !document.hidden) {
    time += delta;
    if (state === "build") {
      const interval = 12000;
      illustration.paintIdle(time % interval, (questionIndex + Math.floor(time / interval)) % 2, quietMotion());
    } else if (state === "celebrate") {
      paintCelebration();
    } else if (state === "turn") {
      if (time >= 305 && !pageSwapped) {
        pageSwapped = true;
        advanceDeck();
        setupQuestion(false);
      }
      if (time >= 610) {
        book.classList.remove("turning");
        state = "build";
        time = 0;
        renderParts();
      }
    }
  }
  requestAnimationFrame(tick);
}

function populateSettings(values) {
  const fields = form.elements;
  fields.min.value = values.min;
  fields.max.value = values.max;
  for (const field of form.querySelectorAll("[name=allowed]")) field.checked = values.allowed.includes(Number(field.value));
  for (const field of ["numbers", "divisions", "sound", "simple"]) fields[field].checked = values[field];
  $("settings-error").hidden = true;
}

function wireControls() {
  for (const name of ["min", "max"]) {
    $(name).replaceChildren(...widths.map(width => new Option(width, width)));
  }
  for (const length of lengths) {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "allowed";
    checkbox.value = length;
    label.append(checkbox, String(length));
    $("allowed").append(label);
  }
  $("settings-button").addEventListener("click", () => {
    endDrag();
    populateSettings(settings);
    dialog.showModal();
  });
  $("close-settings").addEventListener("click", () => dialog.close());
  $("defaults").addEventListener("click", () => populateSettings(defaults));
  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    const next = {
      min: Number(data.get("min")), max: Number(data.get("max")),
      allowed: data.getAll("allowed").map(Number),
      ...Object.fromEntries(["numbers", "divisions", "sound", "simple"].map(key => [key, data.has(key)]))
    };
    const error = validate(next);
    if (error) {
      $("settings-error").textContent = error;
      $("settings-error").hidden = false;
      return;
    }
    const changed = next.min !== settings.min || next.max !== settings.max ||
      next.allowed.join() !== settings.allowed.join();
    settings = next;
    try {
      localStorage.setItem(storageKey, JSON.stringify(settings));
    } catch (error) {
      console.debug("設定を保存できませんでした", error);
    }
    dialog.close();
    if (changed) {
      deck = makeDeck(settings);
      questionIndex = 0;
      setupQuestion();
    } else {
      book.classList.toggle("no-divisions", !settings.divisions);
      book.classList.toggle("simple", quietMotion());
      renderGuide();
      renderTray(false);
      renderParts();
    }
  });
  $("undo").addEventListener("click", () => {
    if (state !== "build" || !history.length) return;
    parts = history.pop();
    sound("undo");
    renderParts();
  });
  $("clear").addEventListener("click", () => {
    if (state === "build" && parts.length) changeParts([]);
  });
  $("skip").addEventListener("click", () => {
    if (state !== "celebrate") return;
    setCharacter(right + bankOffset);
    illustration.paintPose("T02-A");
    nextQuestion();
  });
  tray.addEventListener("scroll", refreshTrayArrows, {passive: true});
  for (const [id, direction] of [["tray-back", -1], ["tray-forward", 1]]) {
    $(id).addEventListener("click", () => tray.scrollBy({left: direction * tray.clientWidth * .64, behavior: "auto"}));
  }
}

async function start() {
  for (const id of ["settings-button", "undo", "clear"]) $(id).disabled = true;
  illustration = await loadIllustration($("landscape"), $("sprite"));
  wireControls();
  deck = makeDeck(settings);
  questionIndex = 0;
  setupQuestion();
  if (!quietMotion()) {
    book.classList.add("opening");
    $("scene").querySelector(".page-turn").addEventListener("animationend", () => book.classList.remove("opening"), {once: true});
  }
  new ResizeObserver(resize).observe(scene);
  requestAnimationFrame(tick);
}

start().catch(error => {
  $("caption").textContent = "絵本を読み込めませんでした。もう一度ひらいてください。";
  console.error(error);
});
