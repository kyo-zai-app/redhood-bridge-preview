const $ = id => document.getElementById(id);
const [presets, manifest, clips] = await Promise.all(['scene_presets','asset_manifest','clips'].map(async id=>{
  const r=await fetch(id+'.json'); if(!r.ok) throw Error(id); return r.json();
}));
const assets=new Map(manifest.assets.map(a=>[a.id,a]));
const scenes=presets.scenes, ctx=$('person').getContext('2d');
let scene=scenes[0], token=0, raf=0, autoTimer=0, fx=null, currentClip=new Map(), label='通常姿勢';
const staticPics=new Map();
async function load(url){
  const img=new Image(); img.src=url; await img.decode(); return img;
}
function draw(f,bank){
  ctx.clearRect(0,0,320,480);ctx.drawImage(bank.get(f.url),f.x,f.y,320,480,0,0,320,480);
}
function state(s){ label=s;$('status').textContent=scene.id+'　'+s; }
function layout(){
  const h=+$('height').value,k=h/1481,w=1024*k,edge=126*k+8, pos=$('position').value;
  const orig=$('origin'), stage=$('stage');stage.style.backgroundColor=$('bg').value;
  orig.style.width=w+'px';orig.style.height=1536*k+'px';
  orig.style.left=(pos==='left'?edge:pos==='right'?stage.clientWidth-edge-w:(stage.clientWidth-w)/2)+'px';
  $('bridge').style.left=({left:'51%',center:'4%',right:'19%'})[pos];
  const a=assets.get(scene.effect);
  if(!a){
    $('effect').hidden=true;
    $('effect').style.rotate='';
    return;
  }
  const side=$('side').value;
  const p=a.placements.find(p=>p.side===side && p.percent===+$('percent').value);
  const [width,height]=p.size.map(size=>size*k);
  let [left,top]=p.xy.map(position=>position*k);
  let rotation='';
  if(scene.id==='S06' && scene.effect==='effect/R-B'){
    const angle=25;
    rotation=(side==='right'?angle:-angle)+'deg';
    // Keep the existing center unless the rotated image would reach the stage edge.
    const radians=angle*Math.PI/180;
    const halfWidth=(width*Math.cos(radians)+height*Math.sin(radians))/2;
    const halfHeight=(width*Math.sin(radians)+height*Math.cos(radians))/2;
    const clampCenter=(center,halfSize,stageSize)=>Math.max(halfSize+2,Math.min(center,stageSize-halfSize-2));
    left=clampCenter(orig.offsetLeft+left+width/2,halfWidth,stage.clientWidth)-orig.offsetLeft-width/2;
    top=clampCenter(orig.offsetTop+top+height/2,halfHeight,stage.clientHeight)-orig.offsetTop-height/2;
  }
  // The animation controls scale separately, so it does not replace the layout rotation.
  Object.assign($('effect').style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px',transform:p.flip_x?'scaleX(-1)':'none',rotate:rotation});
}
function stopFx(){if(fx){fx.onfinish=null;fx.cancel();fx=null;} $('effect').hidden=true;}
function showFx(play=false){
  stopFx();const a=assets.get(scene.effect);
  if(!a||!$('effects').checked||document.hidden)return;
  const el=$('effect');el.src=a.path;
  if($('hold').checked||$('staticMode').checked){el.hidden=false;return;}
  if(!play)return;
  el.hidden=false;const [enter,stay,exit]=a.timing_ms,total=enter+stay+exit;
  const spread=scene.effect==='effect/R-B'&&!$('reduced').checked;
  fx=el.animate([{opacity:0,scale:spread?'.94':'1'},{opacity:1,scale:'1',offset:enter/total},{opacity:1,scale:'1',offset:(enter+stay)/total},{opacity:0,scale:'1'}],{duration:total,easing:'linear'});
  fx.onfinish=()=>{el.hidden=true;fx=null;};
}
function cancel(){
  ++token;cancelAnimationFrame(raf);clearTimeout(autoTimer);currentClip=new Map();
}
function schedule(){
  clearTimeout(autoTimer);
  if(scene.blink.enabled && $('auto').checked && !$('staticMode').checked && !$('reduced').checked && !document.hidden)
    autoTimer=setTimeout(()=>run('blink_'+scene.id),4000+Math.random()*2000);
}
async function run(name,withFx=false){
  cancel();const mine=token, frames=clips[name];state('読込中');
  try {
    const urls=[...new Set(frames.map(f=>f.url))], bank=new Map();
    for(const url of urls){
      const img=staticPics.get(url)||await load(url);if(mine!==token)return;
      bank.set(url,img);if(frames.length===1)staticPics.set(url,img);
    }
    currentClip=bank;if(withFx)showFx(true);
    const first=performance.now();let last=-1;
    function tick(now){
      if(mine!==token)return;
      const i=Math.min(frames.length-1,Math.max(0,Math.floor((now-first)/40)));
      if(last!==i){draw(frames[i],bank);last=i;}
      if(i===frames.length-1){state('表情保持');currentClip=new Map();schedule();return;}
      state(name==='combined'?'首かしげ＋まばたき':name==='tilt'?'首かしげ':'まばたき');raf=requestAnimationFrame(tick);
    }
    tick(first);
  }catch(e){if(mine===token)state('画像を読み込めませんでした。再生で再試行してください。');}
}
function buttons(){
 const freeze=$('staticMode').checked||$('reduced').checked;
 $('blink').disabled=freeze||!scene.blink.enabled;$('tilt').disabled=freeze||scene.id!=='S04';
 for(const b of $('scenes').children)b.setAttribute('aria-pressed',String(b.dataset.scene===scene.id));
}
function select(s,force=false){
 if(scene===s&&!force)return;cancel();stopFx();scene=s;ctx.clearRect(0,0,320,480);
 $('title').textContent=s.label;$('ids').textContent='顔 '+s.expression+'　／　記号 '+(s.effect.split('/')[1]||'なし');
 $('future').textContent=({S03:'隙間を見る動作は今後の試験で扱います。',S06:'うなずきは今後の試験で扱います。',S07:'全身の喜びは今後の試験で扱います。まばたきは抑制中です。'})[s.id]||'';
 buttons();layout();run(s.id,true);
}
for(const s of scenes){
 const b=document.createElement('button');b.dataset.scene=s.id;const small=document.createElement('small');small.textContent=s.id;
 b.append(small,document.createTextNode(s.label));b.onclick=()=>select(s);$('scenes').append(b);
}
$('reduced').checked=matchMedia('(prefers-reduced-motion: reduce)').matches;
$('play').onclick=()=>run($('staticMode').checked||$('reduced').checked?scene.id:scene.id==='S04'?'combined':scene.blink.enabled?'blink_'+scene.id:scene.id,true);
$('blink').onclick=()=>run('blink_'+scene.id);$('tilt').onclick=()=>run('tilt',true);
$('neutral').onclick=()=>select(scenes[0],true);
for(const id of ['height','bg','percent','side','position'])$(id).onchange=()=>{
 if(id==='height')$('percent').value=$('height').value==='120'?'125':'100';
 layout();
};
for(const id of ['effects','hold'])$(id).onchange=()=>showFx(true);
for(const id of ['staticMode','reduced','auto'])$(id).onchange=()=>{buttons();showFx(false);run(scene.id);};
document.addEventListener('visibilitychange',()=>{cancel();stopFx();if(!document.hidden){run(scene.id);showFx(false);}});
new ResizeObserver(layout).observe($('stage'));select(scene,true);
