const $ = id => document.getElementById(id);

async function readJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error(url);
  return response.json();
}

const [assets, presets] = await Promise.all([
  readJson('assets.json'), readJson('scene_presets.json')
]).catch(error => {
  $('status').textContent = '比較データを読み込めませんでした。ページを再読み込みしてください。';
  throw error;
});
const {old, full, stills, effects, frameMs, tile: [width, height]} = assets;
const panels = ['old-stage', 'full-stage'].map(id => {
  const stage = $(id);
  const canvas = stage.querySelector('canvas');
  return {stage, canvas, ctx: canvas.getContext('2d'), effect: stage.querySelector('img'), last: ''};
});
const images = new Map();
const motionScene = {A: 'S01', B: 'S04', C: 'S06'};
const sceneMotion = {S01: 'A', S03: 'B', S04: 'B', S06: 'C'};
const notes = {
  S01: '待機は4.48秒のループ。まばたきは左右で同じ時刻に再生します。',
  S03: '従来版は既存のまばたき。全身動作はS04と共通です。',
  S04: '従来版は3.20秒。全身動作は2.88秒で復帰し、終端の姿勢を保ちます。',
  S06: '従来版は既存のまばたき。全身動作は1.44秒で復帰します。',
  S07: 'まばたきを抑制した正式場面です。'
};
let scene = presets.scenes[0];
let state = 'loading';
let generation = 0;
let raf = 0;
let elapsed = 0;
let lastTick = null;
let loop = false;
let duration = 0;
let showReaction = false;
let blinkAt = Infinity;
let idleVariant = 0;
let speed = 1;

function load(url) {
  if (!images.has(url)) {
    const img = new Image();
    img.src = url;
    images.set(url, img.decode().then(() => img).catch(error => {
      images.delete(url);
      throw error;
    }));
  }
  return images.get(url);
}

function bankFor(frames, symbol) {
  const urls = new Set(frames.map(frame => frame.url));
  if (symbol) urls.add(symbol.path);
  return Promise.all([...urls].map(async url => [url, await load(url)])).then(entries => new Map(entries));
}

let bank = new Map();
const at = (frames, i) => frames[Math.min(frames.length - 1, Math.max(0, i))];
const reduced = () => $('reduced').checked;
const staticMode = () => $('staticMode').checked;
function heldFrames() {
  const first = old[scene.id][0];
  const motion = full[sceneMotion[scene.id]];
  const second = !staticMode() && !reduced() && motion ? motion[0] : stills[scene.id];
  return [first, second ?? first];
}
const effectAsset = () => effects[scene.effect];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function draw(panel, frame) {
  const key = `${frame.url}:${frame.x},${frame.y}`;
  if (panel.last === key) return;
  const image = bank.get(frame.url);
  if (!image) return;
  panel.ctx.clearRect(0, 0, width, height);
  panel.ctx.drawImage(image, frame.x, frame.y, width, height, 0, 0, width, height);
  panel.last = key;
  panel.canvas.dataset.frame = key;
}

function layout() {
  const personHeight = Number($('height').value);
  const k = personHeight / assets.subjectHeight;
  const asset = effectAsset();
  const side = $('side').value;
  const percent = personHeight === 120 ? 125 : 100;
  const placement = asset?.placements.find(p => p.percent === percent && p.side === side);
  const angle = scene.id === 'S06' ? (side === 'right' ? 25 : -25) : 0;
  $('pair').dataset.background = $('background').value;
  for (const {stage, canvas, effect} of panels) {
    canvas.style.width = assets.sourceCanvas[0] * k + 'px';
    canvas.style.height = assets.sourceCanvas[1] * k + 'px';
    if (!placement) continue;
    const [w, h] = placement.size.map(n => n * k);
    const [x, y] = placement.xy.map(n => n * k);
    const {left, top} = canvas.getBoundingClientRect();
    const box = stage.getBoundingClientRect();
    const radians = angle * Math.PI / 180;
    const dx = (w * Math.cos(radians) + h * Math.abs(Math.sin(radians))) / 2;
    const dy = (h * Math.cos(radians) + w * Math.abs(Math.sin(radians))) / 2;
    const centerX = clamp(left - box.left + x + w / 2, dx + 2, box.width - dx - 2);
    const centerY = clamp(top - box.top + y + h / 2, dy + 2, box.height - dy - 2);
    Object.assign(effect.style, {
      left: centerX - w / 2 + 'px', top: centerY - h / 2 + 'px',
      width: w + 'px', height: h + 'px',
      transform: placement.flip_x ? 'scaleX(-1)' : 'none'
    });
    effect.dataset.rotation = String(angle);
    if (!effect.hidden) effect.style.rotate = angle + 'deg';
  }
}

function updateEffect() {
  const asset = effectAsset();
  const [enter, hold, exit] = asset?.timing_ms ?? [0, 0, 0];
  const end = enter + hold + exit;
  const still = staticMode();
  const visible = Boolean(asset && bank.has(asset.path) && $('effects').checked && !document.hidden &&
    state !== 'loading' && (still || (showReaction && elapsed < end)));
  for (const {effect} of panels) {
    effect.hidden = !visible;
    if (!visible) {
      effect.style.rotate = '';
      effect.style.scale = '';
      effect.style.opacity = '';
      continue;
    }
    if (effect.getAttribute('src') !== asset.path) effect.src = asset.path;
    const opacity = still ? 1 : clamp(Math.min(elapsed / enter, (end - elapsed) / exit), 0, 1);
    effect.style.opacity = String(opacity);
    effect.style.rotate = effect.dataset.rotation + 'deg';
    effect.style.scale = String(still || reduced() || scene.id !== 'S06' ? 1 : 0.94 + 0.06 * Math.min(1, elapsed / enter));
  }
}

function chooseBlink(after) {
  const period = assets.idleLoopFrames;
  const options = [];
  const firstCycle = Math.floor((after + 94) / period);
  for (let cycle = firstCycle; cycle <= firstCycle + 1; cycle++) {
    assets.idleBlinkOffsets.forEach((offset, variant) => {
      const start = cycle * period + offset;
      if (start >= after + 94) options.push([start, variant]);
    });
  }
  const nearby = options.filter(([start]) => start <= after + 154);
  [blinkAt, idleVariant] = nearby[Math.floor(Math.random() * nearby.length)] ?? options[0];
}

function sample(frame) {
  const [previous, next] = heldFrames();
  if (staticMode() || reduced()) return [previous, next];
  switch (scene.id) {
    case 'S01': {
      const phase = frame % assets.idleLoopFrames;
      if ($('auto').checked && frame > blinkAt + 10) chooseBlink(frame);
      if ($('auto').checked && frame >= blinkAt && frame <= blinkAt + 10) {
        return [at(old.blink_S01, frame - blinkAt), assets.idleVariants[idleVariant][phase] ?? full.A[phase]];
      }
      return [previous, full.A[phase]];
    }
    case 'S03':
      return [frame < assets.thinkBlinkOffset ? previous :
        at(old.blink_S03, frame - assets.thinkBlinkOffset), at(full.B, frame)];
    case 'S04':
      return [at(old.combined, frame), at(full.B, frame)];
    case 'S06':
      return [frame < assets.joyBlinkOffset ? previous :
        at(old.blink_S06, frame - assets.joyBlinkOffset), at(full.C, frame)];
    default: {
      const blink = $('auto').checked && old['blink_' + scene.id];
      return blink ? [at(blink, frame), at(blink, frame)] : [previous, next];
    }
  }
}

function updatePanels(still = false) {
  const time = loop ? elapsed % duration : elapsed;
  const frame = Math.floor(elapsed / frameMs);
  const frames = still ? heldFrames() : sample(frame);
  panels.forEach((panel, i) => draw(panel, frames[i]));
  $('progress').max = duration || 1;
  $('progress').value = time;
  $('clock').textContent = (time / 1000).toFixed(2) + ' 秒';
  updateEffect();
}

function setState(next, message) {
  state = next;
  $('status').textContent = message;
  $('pause').disabled = state !== 'playing' && state !== 'paused';
  $('pause').textContent = state === 'paused' ? '再開' : '一時停止';
  $('play').textContent = ['playing', 'paused', 'finished'].includes(state) ? '最初から再生' : '再生';
  $('play').disabled = state === 'loading';
}

function cancelTick() {
  cancelAnimationFrame(raf);
  raf = 0;
  lastTick = null;
}

function tick(now) {
  raf = 0;
  if (state !== 'playing' || document.hidden) return;
  if (!document.hasFocus()) {
    clearReaction();
    raf = requestAnimationFrame(tick);
    return;
  }
  elapsed += lastTick === null ? 0 : Math.max(0, now - lastTick) * speed;
  lastTick = now;
  if (!loop && elapsed >= duration) {
    elapsed = duration;
    showReaction = false;
    setState('finished', '再生終了');
    updatePanels();
    return;
  }
  updatePanels();
  raf = requestAnimationFrame(tick);
}

function motionFrames() {
  switch (scene.id) {
    case 'S01': return [...old.blink_S01, ...full.A, ...assets.idleVariants.flatMap(Object.values)];
    case 'S03': return [...old.blink_S03, ...full.B];
    case 'S04': return [...old.combined, ...full.B];
    case 'S06': return [...old.blink_S06, ...full.C];
    default: return old['blink_' + scene.id] ?? old[scene.id];
  }
}

function reactionDuration() {
  const effectTime = effectAsset()?.timing_ms.reduce((a, b) => a + b, 0) ?? 0;
  if (reduced() || staticMode()) return effectTime;
  if (scene.id === 'S01') return assets.idleLoopFrames * frameMs;
  if (scene.id === 'S04') return (old.combined.length - 1) * frameMs;
  if (scene.id === 'S03' || scene.id === 'S06') return (full[sceneMotion[scene.id]].length - 1) * frameMs;
  return Math.max(effectTime, ((old['blink_' + scene.id]?.length ?? 1) - 1) * frameMs);
}

async function display(play) {
  const request = ++generation;
  cancelTick();
  const symbol = effectAsset();
  loop = play && scene.id === 'S01' && !staticMode() && !reduced();
  elapsed = 0;
  duration = reactionDuration();
  showReaction = false;
  setState('loading', '画像を読み込み中');
  updateEffect();
  try {
    const first = heldFrames();
    const files = play && !staticMode() && !reduced() ? [...first, ...motionFrames()] : first;
    const nextBank = await bankFor(files, symbol);
    if (request !== generation) return;
    bank = nextBank;
    if (!play || staticMode() || !duration) {
      setState('ready', staticMode() ? '静止比較' : '再生できます');
      updatePanels(true);
      return;
    }
    showReaction = $('effects').checked;
    if (loop) chooseBlink(0);
    setState('playing', loop ? '同期再生中・ループ' : '同期再生中');
    updatePanels();
    if (!document.hidden) raf = requestAnimationFrame(tick);
  } catch (error) {
    if (request !== generation) return;
    console.error(error);
    setState('error', '画像を読み込めませんでした。再生で再試行してください。');
  }
}

function select(id) {
  scene = presets.scenes.find(item => item.id === id);
  $('scene').value = scene.id;
  $('scene-title').textContent = scene.label;
  $('scene-meta').textContent = [scene.id, scene.expression, scene.effect.split('/')[1] ?? '記号なし'].join(' ／ ');
  $('comparison-note').textContent = notes[scene.id] ?? '正式な表情と記号を比較できます。';
  for (const button of document.querySelectorAll('[data-motion]')) {
    button.setAttribute('aria-pressed', String(button.dataset.motion === sceneMotion[scene.id]));
  }
  for (const panel of panels) {
    panel.ctx.clearRect(0, 0, width, height);
    panel.last = '';
  }
  layout();
  display(false);
}

for (const item of presets.scenes) $('scene').add(new Option(item.id + '　' + item.label, item.id));
for (const button of document.querySelectorAll('[data-motion]')) {
  button.onclick = () => select(motionScene[button.dataset.motion]);
}
$('scene').onchange = () => select($('scene').value);
$('play').onclick = () => display(true);
$('pause').onclick = () => {
  if (state === 'paused') {
    setState('playing', loop ? '同期再生中・ループ' : '同期再生中');
    if (!document.hidden) raf = requestAnimationFrame(tick);
  } else {
    cancelTick();
    setState('paused', '一時停止中');
  }
};
$('speed').onchange = () => { speed = Number($('speed').value); };
for (const id of ['height', 'background', 'side']) $(id).onchange = layout;
$('effects').onchange = () => {
  if (!$('effects').checked) showReaction = false;
  updateEffect();
};
$('auto').onchange = () => {
  if ($('auto').checked && loop) chooseBlink(Math.floor(elapsed / frameMs));
  if (state === 'paused') updatePanels();
};
for (const id of ['staticMode', 'reduced']) $(id).onchange = () => {
  $('auto').disabled = staticMode() || reduced();
  display(false);
};
function clearReaction() {
  lastTick = null;
  showReaction = false;
  updateEffect();
}

window.addEventListener('blur', clearReaction);
document.addEventListener('visibilitychange', () => {
  cancelTick();
  clearReaction();
  if (!document.hidden && state === 'playing') raf = requestAnimationFrame(tick);
});
for (const {stage} of panels) new ResizeObserver(layout).observe(stage);
$('reduced').checked = matchMedia('(prefers-reduced-motion: reduce)').matches;
$('auto').disabled = reduced();
select('S01');
