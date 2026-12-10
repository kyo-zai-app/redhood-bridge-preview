import {lengths, quantityModes, totalLength} from "./lesson.mjs";
import {modes, isCount, widthsFor, defaultsFor, unitFor, choicesFor, validate, makeDeck, canAdd, canRemove, isComplete, guideGroups} from "./mode-rules.mjs";
import {loadIllustration} from "./illustration.mjs";
import {crossingFrame, planCrossing} from "./crossing.mjs";
import {journeyFrame, planJourney} from "./journey.mjs";

const $ = id => document.getElementById(id);
const book = $("book");
const scene = $("scene");
const tray = $("tray");
const placed = $("placed");
const workbench = tray.closest(".workbench");
const handledPointers = new WeakSet();
const booleanOptions = ["numbers", "divisions", "sound", "simple", "backgroundUndo"];
const dialog = $("settings");
const form = $("settings-form");
let unit = 38 / 1080;
const bankOffset = 43 / 1080;
const storagePrefix = "redhood-bridge-prototype-06-";
const legacyKeys = ["redhood-bridge-mode-2-prototype-04","redhood-bridge-mode-2-prototype-03","redhood-bridge-mode-2-prototype-02","redhood-bridge-mode-2-prototype-01","redhood-bridge-mode-2"];
const modeNames = {count5:"かぞえて｜1〜5",count10:"かぞえて｜6〜10",combine:"くみあわせて"};
const captionFor = mode => mode === "count5" ? "木を かぞえて、はしを つくろう" : mode === "count10" ? "5と いくつで、はしを つくろう" : "木を くみあわせて、はしを つくろう";
function initialMode() {
  try { const mode = localStorage.getItem(storagePrefix+"active"); if (modes.includes(mode)) return mode; } catch {}
  return "count5";
}
let settings = readSettings(initialMode());
let illustration;
let crossingSteps;
let deck, questionIndex, width, left, right;
let parts = [];
let nextId = 0;
let drag;
let state = "loading";
let time = 0;
let lastTick;
let journey;
let audio;

function readSettings(mode) {
  const defaults = defaultsFor(mode);
  try {
    let raw = localStorage.getItem(storagePrefix+mode);
    if (mode === "combine" && raw === null) {
      for (const key of legacyKeys) { raw=localStorage.getItem(key); if (raw !== null) break; }
    }
    const stored = JSON.parse(raw);
    if (stored && typeof stored === "object") {
      const allowed = isCount(mode) ? defaults.allowed : lengths.filter(n=>stored.allowed?.includes(n));
      const candidate = { ...defaults, min:stored.min, max:stored.max, allowed,
        quantity:quantityModes.includes(stored.quantity) ? stored.quantity : defaults.quantity,
        ...Object.fromEntries([...booleanOptions,"fiveFirst","countVoice"].map(key=>[key,typeof stored[key]==="boolean"?stored[key]:defaults[key]])) };
      if (!validate(candidate)) return candidate;
    }
  } catch (error) { console.debug("設定を読み込めませんでした",error); }
  return defaults;
}
function speakCount(count) {
  if (!isCount(settings.mode) || !settings.countVoice || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
  try {
    const names=["","いち","に","さん","よん","ご","ろく","なな","はち","きゅう","じゅう"];
    if (!names[count]) return;
    const utterance = new SpeechSynthesisUtterance(names[count]);
    utterance.lang="ja-JP"; utterance.rate=.88;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  } catch (error) { console.debug("数唱音声を再生できませんでした",error); }
}
function stopCount() { if (isCount(settings.mode) && settings.countVoice) window.speechSynthesis?.cancel(); }

const shortEffects = () => settings.simple;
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

function drawGuide(guide, riverWidth, near, far) {
  guide.style.left = percent(near);
  guide.style.width = percent(far - near);
  guide.replaceChildren(...(settings.divisions ? guideGroups(riverWidth, settings).map(size => { const cell=document.createElement("i"); if(size!==1) cell.style.flex=String(size); return cell; }) : []));
}

function renderGuide() {
  drawGuide($("guide"), width, left, right);
}

function renderQuantity(placedLength) {
  const label = $("width-label");
  const mode = settings.quantity;
  const showWidth = mode === "width" || mode === "both";
  const showRemaining = mode === "remaining" || mode === "both";
  label.hidden = !showWidth && !showRemaining;
  const remaining = width - placedLength;
  const signature = `${mode}/${showWidth ? width : ""}/${showRemaining ? remaining : ""}`;
  if (label.dataset.signature === signature) return;
  label.dataset.signature = signature;
  label.replaceChildren();

  if (showWidth) {
    const target = document.createElement("span");
    const amount = document.createElement("b");
    amount.textContent = width;
    target.append("かわの はば ", amount);
    label.append(target);
  }
  if (showRemaining) {
    const result = document.createElement("span");
    if (remaining === 0) {
      result.className = "exact";
      result.textContent = "ぴったり！";
    } else {
      const amount = document.createElement("b");
      amount.textContent = Math.abs(remaining);
      if (remaining > 0) result.append("あと ", amount);
      else {
        result.className = "excess";
        result.append(amount, " おおい");
      }
    }
    if (showWidth) label.append(" ");
    label.append(result);
  }
}

function plank(length, overflow = 0) {
  const face = document.createElement("span");
  face.className = "plank";
  if (settings.mode === "count10" && length === 5) face.classList.add("whole-five");
  face.dataset.length = length;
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
  btn.addEventListener("keydown", () => handledPointers.delete(btn));
  btn.addEventListener("click", event => {
    if (handledPointers.delete(btn) || event.detail || event.pointerType) return;
    if (state === "build") {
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
  tray.replaceChildren(...choicesFor(width, settings).map(length => {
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
  $("overflow-edge").hidden = left + sum * unit < 1;
  renderQuantity(sum);
  const building = state === "build";
  const latest = lastPlaced();
  const undo = $("undo");
  undo.disabled = !building || !latest;
  undo.setAttribute("aria-label", latest ? `長さ ${latest.length} の木をもどす` : "ひとつ もどす");
  const preview = $("undo-preview");
  preview.replaceChildren(...(latest ? [plank(latest.length)] : []));
  for (const button of placed.children) {
    const locked = !canRemove(parts, Number(button.dataset.partId), settings);
    button.disabled = !building || locked;
    if (locked) button.setAttribute("aria-label", "あとから置いた木を戻してから、5の木を戻す");
  }
  for (const button of tray.children) button.disabled = !building || !canAdd(width,parts,Number(button.dataset.length),settings);
  $("settings-button").disabled = !building;
  $("skip").hidden = state !== "celebrate";
  refreshTrayArrows();
}

function resize() {
  if (!illustration) return;
  book.style.setProperty("--tile-unit", `${scene.clientWidth * unit}px`);
  book.style.setProperty("--tray-depth", `${$("guide").getBoundingClientRect().height}px`);
  illustration.paintScene({left, right});
  if (state === "journey") {
    illustration.prepareJourney({left: journey.left, right: journey.right});
    paintJourney();
  }
  refreshTrayArrows();
}

const nearShore = riverWidth => .5 - riverWidth * unit / 2;

function setupQuestion() {
  state = "build";
  journey = undefined;
  $("bridge-track").style.transform = "";
  $("next-track").hidden = true;
  unit = unitFor(settings.mode);
  book.dataset.mode = settings.mode;
  book.querySelector(".mode").textContent = modeNames[settings.mode];
  width = deck[questionIndex];
  left = nearShore(width);
  right = 1 - left;
  parts = [];
  nextId = 0;
  time = 0;
  book.classList.toggle("no-divisions", !settings.divisions);
  book.classList.toggle("simple", shortEffects());
  $("caption").textContent = captionFor(settings.mode);
  $("caption").hidden = false;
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
  endDrag();
  parts = next;
  if (newId !== undefined) speakCount(totalLength(parts)); else stopCount();
  if (isComplete(width, parts, settings)) {
    const distance = (right - left + 2 * bankOffset) * scene.clientWidth;
    crossingSteps = planCrossing(distance, $("sprite").getBoundingClientRect().width, illustration.running);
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

function lastPlaced() {
  return parts.at(-1);
}

function returnToTray(button) {
  const face = button.firstElementChild;
  const source = face.getBoundingClientRect();
  const tile = tray.querySelector(`[data-length="${button.dataset.length}"] .plank`);
  if (!tile || !source.width || !source.height || !face.animate) return;
  const destination = tile.getBoundingClientRect();
  const trayBox = tray.getBoundingClientRect();
  const targetLeft = Math.max(trayBox.left + 4, Math.min(destination.left,
    Math.max(trayBox.left + 4, trayBox.right - destination.width - 4)));
  const dx = targetLeft - source.left;
  const dy = destination.top - source.top;
  const flight = document.createElement("div");
  flight.className = "returning-part";
  flight.classList.toggle("no-divisions", !settings.divisions);
  flight.setAttribute("aria-hidden", "true");
  Object.assign(flight.style, {
    left: `${source.left}px`, top: `${source.top}px`,
    width: `${source.width}px`, height: `${source.height}px`
  });
  const digit = face.querySelector("b");
  if (digit) flight.style.setProperty("--return-type", getComputedStyle(digit).fontSize);
  flight.append(plank(Number(button.dataset.length)));
  document.body.append(flight);
  const animation = flight.animate([
    {transform: "translate(0, 0)", opacity: 1},
    {transform: `translate(${dx * .47}px, ${dy * .42 - 18}px) scale(.98, .88)`, opacity: .96},
    {transform: `translate(${dx}px, ${dy}px)`, opacity: .20}
  ], {duration: shortEffects() ? 170 : 260, easing: "ease-out"});
  animation.finished.then(() => flight.remove(), () => flight.remove());
}

function removePart(id, animate) {
  if (!canRemove(parts,id,settings)) return;
  if (animate) {
    const button = placed.querySelector(`[data-part-id="${id}"]`);
    if (button) returnToTray(button);
  }
  changeParts(parts.filter(part => part.id !== id));
}

function addPart(length) {
  if (!canAdd(width, parts, length, settings)) return;
  const id = nextId++;
  changeParts([...parts, {id, length}], id);
}

function activatePart(button) {
  const {length, partId} = button.dataset;
  if (partId !== undefined) removePart(Number(partId), true);
  else addPart(Number(length));
}

function startPointer(event) {
  if (state !== "build" || drag || event.button !== 0 || !event.isPrimary || event.currentTarget.disabled) return;
  const button = event.currentTarget;
  handledPointers.delete(button);
  drag = {
    pointer: event.pointerId, button,
    partId: button.dataset.partId === undefined ? undefined : Number(button.dataset.partId),
    length: Number(button.dataset.length), x: event.clientX, y: event.clientY,
    trayScroll: event.pointerType === "touch" && tray.contains(button) && tray.scrollWidth > tray.clientWidth
      ? tray.scrollLeft : undefined
  };
  button.setPointerCapture(event.pointerId);
}

function appendTarget(pointX, pointY, current) {
  const length = totalLength(parts);
  if (current.partId !== undefined || !canAdd(width, parts, current.length, settings)) return undefined;
  const bounds = scene.getBoundingClientRect();
  const guide = $("guide").getBoundingClientRect();
  if (pointY < guide.top - Math.min(48, guide.height * .78) ||
      pointY > guide.bottom + Math.min(24, guide.height * .45)) return undefined;
  // A drag into the bridge is a placement, even when the finger is over an
  // earlier plank. The preview always shows the actual append position.
  const x = left + length * unit;
  const center = bounds.left + scene.clientLeft + (x + current.length * unit / 2) * scene.clientWidth;
  const tolerance = Math.min(34, scene.clientWidth * unit);
  if (pointX < guide.left - tolerance || pointX > Math.max(guide.right, center) + tolerance) return undefined;
  return x;
}

function movePointer(event) {
  if (drag?.pointer !== event.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (drag.scrolling || (!drag.proxy && drag.trayScroll !== undefined && Math.abs(dx) >= 10 &&
      Math.abs(dy) < 24 && Math.abs(dx) > 1.6 * Math.abs(dy))) {
    drag.scrolling = true;
    tray.scrollLeft = drag.trayScroll - dx;
    return;
  }
  if (!drag.proxy) {
    if (Math.hypot(dx, dy) < 8) return;
    drag.proxy = document.createElement("div");
    drag.proxy.className = "drag-proxy";
    if (!settings.divisions) drag.proxy.classList.add("no-divisions");
    drag.proxy.setAttribute("aria-hidden", "true");
    const face = drag.button.firstElementChild;
    const size = face.getBoundingClientRect();
    drag.proxy.style.width = `${size.width}px`;
    drag.proxy.style.setProperty("--drag-height", `${size.height}px`);
    drag.proxy.style.setProperty("--drag-type", face.firstElementChild ? getComputedStyle(face.firstElementChild).fontSize : "1rem");
    drag.proxy.append(plank(drag.length));
    drag.button.classList.add("dragging-source");
    document.body.append(drag.proxy);
  }
  drag.proxy.style.left = `${event.clientX}px`;
  drag.proxy.style.top = `${event.clientY}px`;
  const x = appendTarget(event.clientX, event.clientY, drag);
  const preview = $("snap-preview");
  preview.hidden = x === undefined;
  if (x !== undefined) {
    preview.style.left = percent(x);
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
  handledPointers.add(ended.button);
  if (state !== "build" || ended.scrolling) return;
  if (!ended.proxy) {
    const bounds = ended.button.getBoundingClientRect();
    if (event.clientX >= bounds.left && event.clientX <= bounds.right &&
        event.clientY >= bounds.top && event.clientY <= bounds.bottom) activatePart(ended.button);
    return;
  }
  const trayArea = workbench.getBoundingClientRect();
  if (ended.partId !== undefined && event.clientX >= trayArea.left && event.clientX <= trayArea.right &&
      event.clientY >= trayArea.top && event.clientY <= trayArea.bottom) {
    removePart(ended.partId, false);
    return;
  }
  if (appendTarget(event.clientX, event.clientY, ended) !== undefined) addPart(ended.length);
}

function cancelPointer(event) {
  if (drag?.pointer === event.pointerId) endDrag();
}

function nextQuestion() {
  if (state !== "celebrate") return;
  advanceDeck();
  const nextWidth = deck[questionIndex];
  const nextLeft = nearShore(nextWidth);
  const nextRight = 1 - nextLeft;
  const plan = planJourney(right, nextLeft, bankOffset, scene.clientWidth,
    $("sprite").getBoundingClientRect().width, shortEffects());
  journey = {...plan, left: nextLeft, right: nextRight};
  illustration.savePose();
  illustration.prepareJourney({left: nextLeft, right: nextRight});
  drawGuide($("next-guide"), nextWidth, nextLeft, nextRight);
  $("next-track").style.transform = `translateX(${percent(plan.offset)})`;
  $("next-track").hidden = false;
  $("skip").hidden = true;
  $("sparkles").hidden = true;
  $("width-label").hidden = true;
  $("caption").hidden = true;
  state = "journey";
  time = 0;
}

function paintJourney() {
  const fraction = Math.min(1, time / journey.duration);
  const frame = journeyFrame(journey, fraction, illustration.running.samplesPerStep,
    scene.clientWidth, $("sprite").getBoundingClientRect().width);
  illustration.paintJourney(frame.pan, journey.offset);
  $("bridge-track").style.transform = `translateX(${percent(-frame.pan)})`;
  $("next-track").style.transform = `translateX(${percent(journey.offset - frame.pan)})`;
  setCharacter(frame.x);
  illustration.paintWalk(frame.frame, frame.scale, Math.min(1, fraction * 9),
    Math.max(0, (fraction - .90) * 10));
  if (fraction === 1) setupQuestion();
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
  const short = shortEffects();
  const notice = short ? 92 : 180;
  const baseSteps = Math.min(crossingSteps, 10);
  const extraSteps = crossingSteps - baseSteps;
  const run = short ? Math.max(820, baseSteps * 112) + extraSteps * 100
    : 1240 + Math.max(0, baseSteps - 6) * 95 + extraSteps * 76;
  const arrive = notice + run;
  const stop = short ? 65 : 100;
  const joyStart = stop + (short ? 45 : 75);
  const joyHold = short ? 190 : 385;
  const motion = illustration.running;
  const distance = (finish - start) * scene.clientWidth;
  const nominalDistance = (crossingSteps - motion.endOffset) * motion.stride / 1024 * $("sprite").getBoundingClientRect().width;
  const strideScale = distance / nominalDistance;
  if (time < notice) {
    setCharacter(start);
    const phase = Math.min(1, time / notice);
    illustration.paintRun("ready", Math.floor(phase * motion.samplesPerStep),
      1 + (strideScale - 1) * phase, Math.min(1, time / (notice * .54)));
  } else if (time < arrive) {
    const fraction = (time - notice) / run;
    const sample = crossingFrame(fraction, crossingSteps, motion);
    setCharacter(start + (finish - start) * sample.progress);
    illustration.paintRun(sample.clip, sample.frame, strideScale);
  } else {
    setCharacter(finish);
    const rest = time - arrive;
    if (rest < stop * .60) {
      illustration.paintRun("stop", motion.clips.stop.length - 1,
        1 + (strideScale - 1) * (1 - rest / (stop * .60)));
    } else {
      illustration.paintPose(rest < stop ? "T02-00" : rest < joyStart ? "T02-01" : "T02-A");
    }
    if (rest >= joyStart && $("sparkles").hidden) {
      $("sparkles").style.left = percent(finish + .03);
      $("sparkles").hidden = false;
    }
    if (rest >= joyStart + joyHold) nextQuestion();
  }
}

function tick(now) {
  const delta = Math.min(75, now - (lastTick ?? now));
  lastTick = now;
  if (!dialog.open && !document.hidden) {
    time += delta;
    if (state === "build") {
      const interval = 12000;
      illustration.paintIdle(time % interval, (questionIndex + Math.floor(time / interval)) % 2, false);
    } else if (state === "celebrate") {
      paintCelebration();
    } else if (state === "journey") {
      paintJourney();
    }
  }
  requestAnimationFrame(tick);
}

function populateSettings(values) {
  const fields = form.elements;
  fields.learningMode.value = values.mode;
  for (const name of ["min","max"]) $(name).replaceChildren(...widthsFor(values.mode).map(w=>new Option(w,w)));
  $("allowed-fieldset").hidden = isCount(values.mode);
  $("five-first-option").hidden = values.mode !== "count10";
  $("count-voice-option").hidden = !isCount(values.mode);
  fields.fiveFirst.checked = values.fiveFirst;
  fields.countVoice.checked = values.countVoice;
  fields.min.value = values.min;
  fields.max.value = values.max;
  fields.quantity.value = values.quantity;
  for (const field of form.querySelectorAll("[name=allowed]")) field.checked = values.allowed.includes(Number(field.value));
  for (const field of booleanOptions) fields[field].checked = values[field];
  $("settings-error").hidden = true;
}

function wireTap(button, action) {
  let pointer;
  // Some touch browsers skip the compatibility click after the previous drag.
  button.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || button.disabled) return;
    handledPointers.delete(button);
    pointer = event.pointerId;
    button.setPointerCapture(pointer);
  });
  button.addEventListener("pointerup", event => {
    if (pointer !== event.pointerId) return;
    pointer = undefined;
    handledPointers.add(button);
    if (button.contains(document.elementFromPoint(event.clientX, event.clientY))) action();
  });
  button.addEventListener("lostpointercapture", event => {
    if (pointer === event.pointerId) pointer = undefined;
  });
  button.addEventListener("keydown", () => handledPointers.delete(button));
  button.addEventListener("click", () => {
    if (!handledPointers.delete(button)) action();
  });
}

function undoLast() {
  if (state !== "build") return;
  const latest = lastPlaced();
  if (latest) removePart(latest.id, true);
}

function wireBackgroundUndo() {
  let tap;
  const background = target => target instanceof Element && scene.contains(target) && !target.closest("button");
  scene.addEventListener("pointerdown", event => {
    tap = undefined;
    if (state === "build" && settings.backgroundUndo && !drag && event.isPrimary && event.button === 0 &&
        background(event.target)) {
      tap = {id: event.pointerId, x: event.clientX, y: event.clientY};
    }
  });
  scene.addEventListener("pointermove", event => {
    if (tap?.id === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) >= 8) tap = undefined;
  });
  scene.addEventListener("pointercancel", () => { tap = undefined; });
  scene.addEventListener("pointerleave", () => { tap = undefined; });
  scene.addEventListener("pointerup", event => {
    if (tap?.id !== event.pointerId) return;
    const origin = tap;
    tap = undefined;
    if (!drag && settings.backgroundUndo && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 8 &&
        background(document.elementFromPoint(event.clientX, event.clientY))) undoLast();
  });
}

function wireControls() {
  for (const length of lengths) {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "allowed";
    checkbox.value = length;
    label.append(checkbox, String(length));
    $("allowed").append(label);
  }
  wireTap($("settings-button"), () => {
    endDrag();
    populateSettings(settings);
    dialog.showModal();
  });
  wireTap($("close-settings"), () => dialog.close());
  form.elements.learningMode.addEventListener("change", () => populateSettings(readSettings(form.elements.learningMode.value)));
  wireTap($("defaults"), () => populateSettings(defaultsFor(form.elements.learningMode.value)));
  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    const mode = data.get("learningMode");
    const defaults = defaultsFor(mode);
    const next = {
      mode, fiveFirst: data.has("fiveFirst"), countVoice: data.has("countVoice"),
      min: Number(data.get("min")), max: Number(data.get("max")),
      allowed: isCount(mode) ? defaults.allowed : data.getAll("allowed").map(Number),
      quantity: quantityModes.includes(data.get("quantity")) ? data.get("quantity") : defaults.quantity,
      ...Object.fromEntries(booleanOptions.map(key => [key, data.has(key)]))
    };
    const error = validate(next);
    if (error) {
      $("settings-error").textContent = error;
      $("settings-error").hidden = false;
      return;
    }
    const changed = next.mode !== settings.mode || next.fiveFirst !== settings.fiveFirst || next.min !== settings.min || next.max !== settings.max ||
      next.allowed.join() !== settings.allowed.join();
    stopCount();
    settings = next;
    try {
      localStorage.setItem(storagePrefix+settings.mode, JSON.stringify(settings));
      localStorage.setItem(storagePrefix+"active",settings.mode);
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
      book.classList.toggle("simple", shortEffects());
      renderGuide();
      renderTray(false);
      renderParts();
    }
  });
  wireTap($("undo"), undoLast);
  wireBackgroundUndo();
  wireTap($("skip"), () => {
    if (state !== "celebrate") return;
    setCharacter(right + bankOffset);
    illustration.paintPose("T02-A");
    nextQuestion();
  });
  // Older iPad Safari can still rubber-band a fixed document during a touch.
  // Leave the two intentional scroll areas' gestures to the browser.
  document.addEventListener("touchmove", event => {
    if (event.cancelable && event.target instanceof Element && !event.target.closest("#tray, dialog[open]")) {
      event.preventDefault();
    }
  }, {passive: false});
  tray.addEventListener("scroll", refreshTrayArrows, {passive: true});
  for (const [id, direction] of [["tray-back", -1], ["tray-forward", 1]]) {
    wireTap($(id), () => tray.scrollBy({left: direction * tray.clientWidth * .64, behavior: "auto"}));
  }
}

async function start() {
  for (const id of ["settings-button", "undo"]) $(id).disabled = true;
  illustration = await loadIllustration($("landscape"), $("sprite"));
  wireControls();
  deck = makeDeck(settings);
  questionIndex = 0;
  setupQuestion();
  book.classList.add("opening");
  scene.querySelector(".page-turn").addEventListener("animationend", () => book.classList.remove("opening"), {once: true});
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(scene);
  resizeObserver.observe($("guide"));
  requestAnimationFrame(tick);
}

start().catch(error => {
  $("caption").textContent = "絵本を読み込めませんでした。もう一度ひらいてください。";
  console.error(error);
});
