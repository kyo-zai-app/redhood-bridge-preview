const $ = id => document.getElementById(id);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const media = matchMedia('(max-width: 719px)');
const sceneMotion = {S01: 'A', S03: 'B', S04: 'B', S06: 'C'};
const motionScene = {A: 'S01', B: 'S04', C: 'S06'};
const titles = ['現行版', '改善案Ⅰ', '改善案Ⅱ'];

async function readJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error(url);
  return response.json();
}

async function start() {
  const [assets, presets] = await Promise.all([readJson('assets.json'), readJson('scene_presets.json')]);
  const {motions, stills, effects, frameMs, tile: [width, height]} = assets;
  const stageOptions = ['first', 'second'].map($);
  const availableScenes = presets.scenes.filter(item => item.id in sceneMotion);
  const scenes = Object.fromEntries(availableScenes.map(item => [item.id, item]));
  const panels = titles.map((title, index) => {
    const node = $('panel-template').content.firstElementChild.cloneNode(true);
    const canvas = node.querySelector('canvas');
    const panel = {
      node, title, canvas, ctx: canvas.getContext('2d'), stage: node.querySelector('.stage'),
      button: node.querySelector('button'), effect: node.querySelector('img'),
      clock: node.querySelector('output'), elapsed: 0, last: '', symbol: false
    };
    panel.button.onclick = () => prepare([panel], true);
    $('pair').append(node);
    stageOptions.forEach(select => select.add(new Option(title, String(index))));
    return panel;
  });
  availableScenes.forEach(item => $('scene').add(new Option(item.id + ' ' + item.label, item.id)));
  stageOptions[0].value = '0';
  stageOptions[1].value = '2';

  let scene = scenes.S01;
  let run = [];
  let sharedBlink = [];
  let state = 'ready';
  let generation = 0;
  let raf = 0;
  let lastTick = null;
  let speed = 1;
  let imageBank = new Map();

  const category = () => sceneMotion[scene.id];
  const symbolAsset = () => effects[scene.effect];
  const visible = () => panels.filter(panel => !panel.node.hidden);
  const isStatic = () => $('staticMode').checked;
  const reduced = () => $('reduced').checked;
  const interval = () => category() === 'A' && $('idle').value === 'interval' && !reduced();
  const auto = () => interval() && $('auto').checked && !isStatic();

  async function decode(url, signal) {
    if (url.endsWith('.webp') && typeof createImageBitmap === 'function') {
      const response = await fetch(url, {signal});
      if (!response.ok) throw Error(url);
      // HTMLImageElement.decode() does not pin the decoded pixels. Retain an
      // ImageBitmap so the first draw from each sheet cannot decode it again.
      return createImageBitmap(await response.blob());
    }
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  }

  let imageRequests = new AbortController();

  function load(url) {
    const bank = imageBank;
    if (!bank.has(url)) {
      const entry = {};
      entry.ready = decode(url, imageRequests.signal).then(image => {
        if (bank === imageBank) entry.image = image;
        else image.close?.();
      }).catch(error => {
        bank.delete(url);
        throw error;
      });
      bank.set(url, entry);
    }
    return bank.get(url).ready;
  }

  function releaseImages() {
    imageRequests.abort();
    imageRequests = new AbortController();
    const oldBank = imageBank;
    imageBank = new Map();
    for (const {image} of oldBank.values()) image?.close?.();
    oldBank.clear();
  }

  function loadFrames(frames) {
    const urls = new Set(frames.map(frame => frame.url));
    const asset = symbolAsset();
    if (asset) urls.add(asset.path);
    return Promise.all([...urls].map(load));
  }

  function resting(panel) {
    return isStatic() || reduced() ? stills[scene.id] : panel.motion.frames[0];
  }

  function draw(panel, frame, fresh = false) {
    const key = `${frame.url}:${frame.x},${frame.y}`;
    if (panel.last === key) return;
    const image = imageBank.get(frame.url)?.image;
    if (!image) return;
    const [w, h] = fresh ? assets.newTile : assets.tile;
    panel.ctx.clearRect(0, 0, width, height);
    panel.ctx.drawImage(image, frame.x, frame.y, w, h, 0, 0, width, height);
    panel.last = key;
    panel.canvas.dataset.frame = key;
  }

  function layout() {
    const personHeight = Number($('height').value);
    const k = personHeight / assets.subjectHeight;
    const side = $('side').value;
    const placement = symbolAsset()?.placements.find(p => p.percent === (personHeight === 120 ? 125 : 100) &&
                                                         p.side === side);
    const angle = scene.id === 'S06' ? (side === 'right' ? 25 : -25) : 0;
    $('pair').dataset.background = $('background').value;
    $('pair').style.setProperty('--stage-height', personHeight + 31 + 'px');
    for (const {stage, canvas, effect} of visible()) {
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
        left: centerX - w / 2 + 'px', top: centerY - h / 2 + 'px', width: w + 'px', height: h + 'px',
        transform: placement.flip_x ? 'scaleX(-1)' : 'none'
      });
      effect.dataset.rotation = String(angle);
      if (!effect.hidden) effect.style.rotate = angle + 'deg';
    }
  }

  function updateEffect(panel) {
    const asset = symbolAsset();
    if (!asset && panel.effect.hidden) return;
    const [enter, hold, exit] = asset?.timing_ms ?? [0, 0, 0];
    const end = enter + hold + exit;
    const {elapsed, effect} = panel;
    const still = isStatic();
    const show = Boolean(asset && imageBank.get(asset.path)?.image &&
      $('effects').checked && !document.hidden && (still || (panel.symbol && elapsed < end)));
    if (!show) {
      if (effect.hidden) return;
      effect.hidden = true;
      effect.style.rotate = '';
      effect.style.scale = '';
      effect.style.opacity = '';
      return;
    }
    effect.hidden = false;
    if (effect.getAttribute('src') !== asset.path) effect.src = asset.path;
    const opacity = still ? 1 : clamp(Math.min(elapsed / enter, (end - elapsed) / exit), 0, 1);
    effect.style.opacity = String(opacity);
    effect.style.rotate = effect.dataset.rotation + 'deg';
    effect.style.scale = String(still || reduced() || scene.id !== 'S06' ? 1 :
      0.94 + 0.06 * Math.min(1, elapsed / enter));
  }

  function duration(panel) {
    if (reduced()) return symbolAsset()?.timing_ms.reduce((total, span) => total + span, 0) ?? 0;
    return interval() ? Infinity : panel.motion.duration * frameMs;
  }

  // A0 blinks only at its two evaluated offsets. While comparing more than
  // one plan, use those offsets when every participating improvement is still.
  function scheduleBlink(frame, active) {
    const period = assets.idleLoopFrames;
    for (let cycle = Math.floor((frame + 94) / period); ; cycle++) {
      for (const [variant, offset] of assets.idleBlinkOffsets.entries()) {
        const start = cycle * period + offset;
        if (start < frame + 94) continue;
        if (active.every(panel => panel.code === 'A0' ||
            start % panel.motion.period >= panel.motion.duration &&
            start % panel.motion.period + 5 < panel.motion.period)) return [start, variant];
      }
    }
  }

  function showFrame(panel) {
    const frame = Math.floor(panel.elapsed / frameMs);
    const {motion} = panel;
    let pose = resting(panel);
    let fresh = false;
    if (!reduced() && !isStatic()) {
      const phase = interval() ? frame % motion.period : frame;
      pose = motion.frames[Math.min(phase, motion.duration)];
      fresh = panel.code[1] !== '0' && phase > 0 && phase < motion.duration;
      const [blink, variant] = sharedBlink;
      if (auto() && run.includes(panel) && frame >= blink + 2 && frame <= blink + 5) {
        if (panel.code === 'A0') {
          pose = assets.idleVariants[variant][phase] ?? pose;
        } else {
          pose = assets.neutralBlink[frame - blink];
          fresh = true;
        }
      }
    }
    draw(panel, pose, fresh);
    const time = (panel.elapsed / 1000).toFixed(2) + ' 秒';
    if (panel.clock.textContent !== time) panel.clock.textContent = time;
    const elapsed = String(panel.elapsed);
    if (panel.node.dataset.elapsed !== elapsed) panel.node.dataset.elapsed = elapsed;
    updateEffect(panel);
  }

  function setState(next, message) {
    state = next;
    $('status').textContent = message;
    $('status').dataset.state = next;
    $('pause').disabled = next !== 'playing' && next !== 'paused';
    $('pause').textContent = next === 'paused' ? '再開' : '一時停止';
    $('play').disabled = next === 'loading' || isStatic();
    panels.forEach(panel => { panel.button.disabled = $('play').disabled; });
  }

  function stopTick() {
    cancelAnimationFrame(raf);
    raf = 0;
    lastTick = null;
  }

  function tick(now) {
    raf = 0;
    if (state !== 'playing' || document.hidden) return;
    if (!document.hasFocus()) {
      dismissSymbols();
      raf = requestAnimationFrame(tick);
      return;
    }
    const delta = lastTick === null ? 0 : Math.max(0, now - lastTick) * speed;
    lastTick = now;
    for (const panel of run) panel.elapsed = Math.min(duration(panel), panel.elapsed + delta);
    const frame = Math.floor(run[0].elapsed / frameMs);
    if (auto() && frame > sharedBlink[0] + 5) sharedBlink = scheduleBlink(frame, run);
    run.forEach(showFrame);
    if (run.every(panel => panel.elapsed >= duration(panel))) {
      setState('finished', '再生終了');
      return;
    }
    raf = requestAnimationFrame(tick);
  }

  async function prepare(active, play) {
    const request = ++generation;
    stopTick();
    run = [];
    sharedBlink = [];
    for (const panel of panels) {
      panel.symbol = false;
      updateEffect(panel);
    }
    setState('loading', '画像を読み込み中');
    const files = active.flatMap(panel => play && !reduced() ? panel.motion.frames : [resting(panel)]);
    if (play && interval()) {
      if (active.some(panel => panel.code === 'A0')) files.push(...assets.idleVariants.flatMap(Object.values));
      if (active.some(panel => panel.code !== 'A0')) files.push(...Object.values(assets.neutralBlink));
    }
    try {
      await loadFrames(files);
      if (request !== generation) return;
      if (play) {
        for (const panel of active) {
          panel.elapsed = 0;
          panel.symbol = $('effects').checked;
        }
      }
      if (!play || !active.some(panel => duration(panel))) {
        setState('ready', isStatic() ? '静止比較' : '再生できます');
        active.forEach(showFrame);
        return;
      }
      run = active;
      if (auto()) sharedBlink = scheduleBlink(0, run);
      setState('playing', active.length === 1 ? active[0].code + ' を再生中' : '同時再生中');
      active.forEach(showFrame);
      if (!document.hidden) raf = requestAnimationFrame(tick);
    } catch {
      if (request === generation) setState('error', isStatic() ?
        '画像を読み込めませんでした。静止比較を切り替えて再試行できます。' :
        '画像を読み込めませんでした。再生で再試行できます。');
    }
  }

  function select(id) {
    scene = scenes[id];
    $('scene').value = id;
    $('scene-title').textContent = scene.label;
    $('scene-meta').textContent = [id, scene.expression, scene.effect.split('/')[1] ?? '記号なし'].join(' ／ ');
    for (const button of document.querySelectorAll('[data-motion]')) {
      button.setAttribute('aria-pressed', String(button.dataset.motion === category()));
    }
    $('idle-option').hidden = category() !== 'A';
    $('idle').disabled = reduced() || isStatic();
    $('auto').disabled = !interval() || isStatic();
    $('comparison-note').textContent = interval() ?
      '最初だけ揃えて開始します。A0は連続、A1・A2は静止を挟んで繰り返します。' :
      category() === 'A' ? '現行版を含む各仕草を1回再生し、中立姿勢で止まります。' :
      '各案を元の速度で1回再生します。先に終わった案は復帰姿勢で待ちます。';
    const chosen = stageOptions.map(select => Number(select.value));
    panels.forEach((panel, index) => {
      panel.node.hidden = media.matches && !chosen.includes(index);
      panel.node.style.order = media.matches ? chosen.indexOf(index) : index;
      panel.code = category() + index;
      panel.node.dataset.code = panel.code;
      panel.motion = motions[panel.code];
      panel.node.querySelector('strong').textContent = panel.code + '　' + panel.title;
      const timing = (panel.motion.duration * frameMs / 1000).toFixed(2) + ' 秒';
      panel.node.querySelector('figcaption span').textContent = interval() ?
        timing + ' ／ 周期 ' + (panel.motion.period * frameMs / 1000).toFixed(2) + ' 秒' : timing;
      panel.canvas.setAttribute('aria-label', panel.code + ' ' + panel.title + 'の赤ずきん');
      panel.button.setAttribute('aria-label', panel.code + 'を個別再生');
      panel.ctx.clearRect(0, 0, width, height);
      delete panel.canvas.dataset.frame;
      panel.elapsed = 0;
      panel.clock.textContent = '0.00 秒';
      panel.node.dataset.elapsed = '0';
      panel.last = '';
      panel.effect.removeAttribute('src');
    });
    releaseImages();
    layout();
    prepare(visible(), false);
  }

  for (const button of document.querySelectorAll('[data-motion]')) {
    button.onclick = () => select(motionScene[button.dataset.motion]);
  }
  $('scene').onchange = () => select($('scene').value);
  $('play').onclick = () => prepare(visible(), true);
  $('pause').onclick = () => {
    if (state === 'paused') {
      setState('playing', run.length === 1 ? run[0].code + ' を再生中' : '同時再生中');
      if (!document.hidden) raf = requestAnimationFrame(tick);
    } else {
      stopTick();
      setState('paused', '一時停止中');
    }
  };
  $('speed').onchange = () => { speed = Number($('speed').value); };
  for (const id of ['height', 'background', 'side']) $(id).onchange = layout;
  $('effects').onchange = () => {
    if (!$('effects').checked) panels.forEach(panel => { panel.symbol = false; });
    panels.forEach(updateEffect);
  };
  $('auto').onchange = () => {
    if (auto() && run.length) sharedBlink = scheduleBlink(Math.floor(run[0].elapsed / frameMs), run);
    run.forEach(showFrame);
  };
  for (const id of ['idle', 'staticMode', 'reduced']) $(id).onchange = () => select(scene.id);
  stageOptions.forEach((select, index) => {
    select.onchange = () => {
      const other = stageOptions[1 - index];
      if (select.value === other.value) other.value = select.dataset.previous;
      stageOptions.forEach(item => { item.dataset.previous = item.value; });
      selectScene();
    };
    select.dataset.previous = select.value;
  });
  const selectScene = () => select(scene.id);
  media.addEventListener('change', selectScene);

  function dismissSymbols() {
    lastTick = null;
    panels.forEach(panel => {
      panel.symbol = false;
      updateEffect(panel);
    });
  }
  window.addEventListener('blur', dismissSymbols);
  document.addEventListener('visibilitychange', () => {
    stopTick();
    dismissSymbols();
    if (!document.hidden && state === 'playing') raf = requestAnimationFrame(tick);
  });
  const observer = new ResizeObserver(layout);
  panels.forEach(panel => observer.observe(panel.stage));
  $('reduced').checked = matchMedia('(prefers-reduced-motion: reduce)').matches;
  select('S01');
}

start().catch(() => {
  $('status').textContent = '比較データを読み込めませんでした。ページを再読み込みしてください。';
  $('status').dataset.state = 'error';
});
