import * as THREE from 'three';
import { FIXED_DT, MAX_BRANCHES, SpellSimulation, type Branch, type PerformanceEvent } from './sim';

const sim = new SpellSimulation(18472);
const canvas = document.querySelector<HTMLCanvasElement>('#arena')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.setClearColor(0x080d1a, 0);
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-12, 12, 8, -8, 0.1, 100);
camera.position.set(0, 0, 40); camera.lookAt(0, 0, 0);

const colors = [0x70f6e6, 0xffd06f, 0xa897ff, 0xff81bd, 0x8cbcff, 0xc1ff8c, 0xff976f, 0x85d7ff];
const mat = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: false, blending: opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending });
const circle = (radius: number, segments = 64) => new THREE.CircleGeometry(radius, segments);

// Persistent arena geometry: one bounded grid and four target indicator assemblies.
const gridPositions: number[] = [];
for (let x = -12; x <= 12; x += 1) { gridPositions.push(x, -8, -0.2, x, 8, -0.2); }
for (let y = -8; y <= 8; y += 1) { gridPositions.push(-12, y, -0.2, 12, y, -0.2); }
const gridGeometry = new THREE.BufferGeometry(); gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3));
scene.add(new THREE.LineSegments(gridGeometry, new THREE.LineBasicMaterial({ color: 0x405078, transparent: true, opacity: 0.18 })));
const borderPoints = [new THREE.Vector3(-12,-8,-.15),new THREE.Vector3(12,-8,-.15),new THREE.Vector3(12,8,-.15),new THREE.Vector3(-12,8,-.15)];
const border = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(borderPoints), new THREE.LineBasicMaterial({ color: 0x7885ba, transparent:true, opacity:.42 })); scene.add(border);
const runePositions = [-9.7,-6.3,-2,2,6.3,9.7];
for (const x of runePositions) {
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x,-8,-.1),new THREE.Vector3(x,8,-.1)]);
  scene.add(new THREE.Line(g,new THREE.LineDashedMaterial({color:0x8c83d3,transparent:true,opacity:.12,dashSize:.14,gapSize:.34})));
  (scene.children[scene.children.length - 1] as THREE.Line).computeLineDistances();
}

interface TargetVisual { group: THREE.Group; core: THREE.Mesh; ring: THREE.Mesh; halo: THREE.Mesh; telegraph: THREE.Line; telegraphPosition: THREE.BufferAttribute; telegraphDistance: THREE.BufferAttribute; label: THREE.Sprite; material: THREE.MeshBasicMaterial }
const targetVisuals = new Map<string, TargetVisual>();
const targetPalette: Record<string, number> = { Cinder: 0xff7b73, Tide: 0x62d9ff, Gale: 0xc18bff, Aether: 0x7dffe1 };
const makeLabel = (text: string, color: string) => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const ctx = c.getContext('2d')!;
  ctx.font = '600 22px monospace'; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(text,128,39);
  const tex = new THREE.CanvasTexture(c); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); s.scale.set(2.8,.7,1); return s;
};
for (const t of sim.targets) {
  const color = targetPalette[t.id]; const group = new THREE.Group(); scene.add(group);
  const haloMat = new THREE.MeshBasicMaterial({ color, transparent:true, opacity:.1, side:THREE.DoubleSide, blending:THREE.AdditiveBlending, depthWrite:false });
  const halo = new THREE.Mesh(circle(t.radius * 1.8), haloMat); halo.position.z=-.01; group.add(halo);
  const ring = new THREE.Mesh(new THREE.RingGeometry(t.radius*.77,t.radius,64), new THREE.MeshBasicMaterial({color,transparent:true,opacity:.72,side:THREE.DoubleSide,depthWrite:false})); group.add(ring);
  const coreMat = new THREE.MeshBasicMaterial({color,transparent:true,opacity:.4,depthWrite:false}); const core = new THREE.Mesh(circle(t.radius*.45),coreMat); core.position.z=.02; group.add(core);
  const telegraphGeom = new THREE.BufferGeometry();
  const telegraphPosition = new THREE.BufferAttribute(new Float32Array(6),3).setUsage(THREE.DynamicDrawUsage);
  const telegraphDistance = new THREE.BufferAttribute(new Float32Array(2),1).setUsage(THREE.DynamicDrawUsage);
  telegraphGeom.setAttribute('position',telegraphPosition);telegraphGeom.setAttribute('lineDistance',telegraphDistance);
  const telegraph = new THREE.Line(telegraphGeom,new THREE.LineDashedMaterial({color,transparent:true,opacity:.48,dashSize:.12,gapSize:.1})); scene.add(telegraph);
  const label=makeLabel(`${t.id.toUpperCase()} · ${t.required}E`, new THREE.Color(color).getStyle()); label.position.set(0,-t.radius-0.5,.1); group.add(label);
  targetVisuals.set(t.id,{group,core,ring,halo,telegraph,telegraphPosition,telegraphDistance,label,material:coreMat});
}

interface TrailVisual { line: THREE.Line; attr: THREE.BufferAttribute; head: THREE.Mesh; aura: THREE.Mesh; selection: THREE.Mesh; label: THREE.Sprite; material: THREE.LineBasicMaterial }
const trailPool: TrailVisual[] = [];
for (let i=0;i<MAX_BRANCHES;i++) {
  const positions = new Float32Array(84*3); const geom = new THREE.BufferGeometry(); const attr = new THREE.BufferAttribute(positions,3); attr.setUsage(THREE.DynamicDrawUsage); geom.setAttribute('position',attr); geom.setDrawRange(0,0);
  const material = new THREE.LineBasicMaterial({color:colors[i],transparent:true,opacity:.9,linewidth:1.5,blending:THREE.AdditiveBlending,depthWrite:false});
  const line = new THREE.Line(geom,material); scene.add(line);
  const head = new THREE.Mesh(circle(.13,16),mat(colors[i])); head.position.z=.35; scene.add(head);
  const aura = new THREE.Mesh(circle(.35,24),mat(colors[i],.16)); aura.position.z=.25; scene.add(aura);
  const selection = new THREE.Mesh(new THREE.RingGeometry(.4,.44,32),new THREE.MeshBasicMaterial({color:0xf0efff,transparent:true,opacity:.85,side:THREE.DoubleSide,depthWrite:false}));selection.position.z=.3;scene.add(selection);
  const label=makeLabel(`BRANCH ${i+1}`,new THREE.Color(colors[i]).getStyle());label.scale.set(1.5,.38,1);label.position.z=.42;scene.add(label);
  trailPool.push({line,attr,head,aura,selection,label,material});
}

const particleGeo = new THREE.SphereGeometry(.045,6,6);
interface Particle { mesh: THREE.Mesh; vx:number; vy:number; life:number; max:number }
const particles: Particle[] = [];
for(let i=0;i<84;i++){const mesh=new THREE.Mesh(particleGeo,new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));scene.add(mesh);particles.push({mesh,vx:0,vy:0,life:0,max:0});}
interface EventPulse { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; life: number; duration: number; radius: number }
const pulseGeometry=new THREE.RingGeometry(.9,1,48);const pulsePool:EventPulse[]=[];
for(let i=0;i<12;i++){const material=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,depthWrite:false});const mesh=new THREE.Mesh(pulseGeometry,material);mesh.position.z=.33;mesh.visible=false;scene.add(mesh);pulsePool.push({mesh,material,life:0,duration:0,radius:1});}
sim.onEffect=(x,y,strength)=>{
  const count=sim.reducedMotion?8:Math.min(28,Math.round(12+strength*9));
  let emitted=0;
  for(const p of particles){if(p.life>0)continue;const a=sim.rng.next()*Math.PI*2;const speed=.6+sim.rng.next()*2.5*strength;p.mesh.position.set(x,y,.4+sim.rng.next()*.2);p.vx=Math.cos(a)*speed;p.vy=Math.sin(a)*speed;p.max=.35+sim.rng.next()*.6;p.life=p.max;(p.mesh.material as THREE.MeshBasicMaterial).color.setHex(colors[Math.floor(sim.rng.next()*colors.length)]);p.mesh.scale.setScalar(.8+sim.rng.next()*1.4);(p.mesh.material as THREE.MeshBasicMaterial).opacity=.9;emitted++;if(emitted>=count)break;}
  const pulse=pulsePool.find(p=>p.life<=0);if(pulse){pulse.life=pulse.duration=sim.reducedMotion ? 0.26 : 0.66 + strength * 0.12;pulse.radius=.7+strength*1.05;pulse.material.color.setHex(strength<.8?0xffd06f:strength<1.1?0x9caeff:0xf7f3ff);pulse.material.opacity=.85;pulse.mesh.position.set(x,y,.33);pulse.mesh.scale.setScalar(.1);pulse.mesh.visible=true;}
};

const $=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const scoreEl=$('score'),chainEl=$('chain'),precisionEl=$('precision'),efficiencyEl=$('efficiency'),timeEl=$('time'),countEl=$('branchCount'),energyEl=$('energyTotal'),targetCountEl=$('targetCount'),targetList=$('targetList'),branchList=$('branchList'),perfEl=$('perf'),center=$('centerMessage'),toast=$('toast');
let toastTimer=0;const notify=(text:string)=>{toast.textContent=text;toast.classList.add('show');window.clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>toast.classList.remove('show'),1450);};
const timeText=(seconds:number)=>{const n=Math.ceil(seconds);return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;};
let lastUiTick=-1;let renderedBranchSignature:string|null=null;let renderedTargetRows=false;let aimSound=false;let audioContext:AudioContext|null=null;let audioGain:GainNode|null=null;const frameSamples:number[]=[];
function playTone(frequency=690){if(!aimSound)return;try{if(!audioContext)audioContext=new AudioContext();if(!audioGain){audioGain=audioContext.createGain();audioGain.connect(audioContext.destination);}audioGain.gain.value=Number(($('volume') as HTMLInputElement).value)*.08;const oscillator=audioContext.createOscillator();oscillator.type='sine';oscillator.frequency.value=frequency;oscillator.connect(audioGain);oscillator.start();oscillator.stop(audioContext.currentTime+.12);}catch{}}
function drawHud(force=false){
  if(!force&&lastUiTick===sim.tick)return;lastUiTick=sim.tick;
  scoreEl.textContent=String(sim.score).padStart(6,'0');chainEl.textContent=`×${sim.chain}`;precisionEl.textContent=sim.activations.length?`${Math.round(sim.precision/sim.activations.length*100)}%`:'—';efficiencyEl.textContent=`${Math.round(sim.efficiency)}%`;timeEl.textContent=sim.mode==='practice'?'∞':timeText(sim.remaining);targetCountEl.textContent=`${sim.targets.filter(t=>t.activated).length} / ${sim.targets.length}`;countEl.textContent=`${sim.activeCount} / 8`;energyEl.textContent=sim.remainingEnergy.toFixed(1);
  $('timeProgress').style.width=sim.mode==='practice'?'100%':`${sim.remaining/120*100}%`;($('castButton') as HTMLButtonElement).disabled=sim.hasCast||sim.finished;($('slowToggle') as HTMLInputElement).checked=sim.slowPractice;($('assistToggle') as HTMLInputElement).checked=sim.aimAssist;($('motionToggle') as HTMLInputElement).checked=sim.reducedMotion;
  if(!renderedTargetRows){targetList.innerHTML=sim.targets.map(t=>`<div class="target-row" data-target="${t.id}"><span class="target-dot" style="color:#${targetPalette[t.id].toString(16)}"></span><span>${t.id}</span><small>${t.required}E</small></div>`).join('');renderedTargetRows=true;}
  sim.targets.forEach((t,i)=>targetList.children[i]?.classList.toggle('done',t.activated));
  const live=sim.branches.filter(b=>b.alive);const emptyState=sim.finished?'finished':sim.hasCast?'spent':'empty';const signature=`${live.map(b=>b.id).join(',')}|${live.length?'live':emptyState}`;
  if(signature!==renderedBranchSignature){renderedBranchSignature=signature;if(!live.length)branchList.innerHTML=`<div class="empty-state">${sim.finished?'No active branches':sim.hasCast?'Trajectory spent · R to reset':'Cast to begin your performance'}</div>`;else branchList.innerHTML=live.map(b=>`<button class="branch-row" data-id="${b.id}" data-energy-display="${Math.round(b.energy)}" aria-label="Select branch ${b.id}, ${Math.floor(b.energy)} energy"><span class="branch-index">${String(b.id).padStart(2,'0')}</span><span class="branch-meta"><span class="branch-name">BRANCH ${b.id}</span><span class="energy-bar"><span class="energy-fill" style="display:block;width:${Math.max(0,b.energy)}%"></span></span></span><span class="energy-number">${b.energy.toFixed(0)}E</span></button>`).join('');branchList.querySelectorAll<HTMLButtonElement>('.branch-row').forEach(el=>el.onclick=()=>{sim.selectedId=Number(el.dataset.id);drawHud(true);});}
  for(const b of live){const el=branchList.querySelector<HTMLButtonElement>(`[data-id="${b.id}"]`);if(!el)continue;el.classList.toggle('selected',b.id===sim.selectedId);el.querySelector('.branch-name')!.textContent=`${b.id===sim.selectedId?'SELECTED':'BRANCH'} ${b.id}`;if(el.dataset.energyDisplay!==String(Math.round(b.energy))){el.dataset.energyDisplay=String(Math.round(b.energy));el.setAttribute('aria-label',`Select branch ${b.id}, ${Math.floor(b.energy)} energy`);el.querySelector<HTMLElement>('.energy-fill')!.style.width=`${Math.max(0,b.energy)}%`;el.querySelector<HTMLElement>('.energy-number')!.textContent=`${b.energy.toFixed(0)}E`;}}
  perfEl.textContent=frameSamples.length?`${SpellSimulation.percentile(frameSamples,.95).toFixed(1)} ms`:'—';
  if(sim.finished){$('app').classList.add('finished');center.textContent=`TIME · ${sim.score.toLocaleString()} POINTS · ${sim.activations.length} ACTIVATIONS`;}
  else if(sim.hasCast&&sim.activeCount===0)center.textContent=sim.liveTargets.length===0?'ALL FOUR RESONATORS ANSWERED':'CAST SPENT · R TO RESET';
}

function syncVisuals(time:number){
  for(const t of sim.targets){const v=targetVisuals.get(t.id)!;v.group.position.set(t.x,t.y,0);v.group.visible=!t.activated;v.core.scale.setScalar(sim.reducedMotion?1:.8+Math.sin(time*3+t.phase)*.1);v.ring.rotation.z=sim.reducedMotion?0:time*.22*(t.speed>0?1:-1);(v.halo.material as THREE.MeshBasicMaterial).opacity=t.activated?0:sim.reducedMotion ? 0.08 : 0.08 + 0.04 * Math.sin(time*2+t.phase);
    const vx=-Math.sin(time*t.speed+t.phase)*t.orbit*t.speed;const vy=Math.cos(time*t.speed*1.27+t.phase)*t.orbit*1.14*t.speed*1.27;const positions=v.telegraphPosition.array as Float32Array;positions[0]=t.x;positions[1]=t.y;positions[2]=-.08;positions[3]=t.x+vx*.65;positions[4]=t.y+vy*.65;positions[5]=-.08;v.telegraphPosition.needsUpdate=true;(v.telegraphDistance.array as Float32Array)[1]=Math.hypot(vx,vy)*.65;v.telegraphDistance.needsUpdate=true;v.telegraph.visible=!t.activated;
  }
  const live=sim.branches.filter(b=>b.alive);
  trailPool.forEach((v,i)=>{const b=live[i];if(!b){v.line.visible=v.head.visible=v.aura.visible=v.selection.visible=v.label.visible=false;return;}v.line.visible=v.head.visible=v.aura.visible=v.label.visible=true;const n=Math.min(84,b.trail.length);for(let j=0;j<n;j++){const p=b.trail[b.trail.length-n+j];v.attr.array[j*3]=p[0];v.attr.array[j*3+1]=p[1];v.attr.array[j*3+2]=.2;}v.attr.needsUpdate=true;v.line.geometry.setDrawRange(0,n);v.material.opacity=.25+.65*Math.min(1,b.energy/70);v.head.position.set(b.x,b.y,.35);v.aura.position.set(b.x,b.y,.25);const energyScale=.7+Math.min(1,b.energy/100)*.75;v.aura.scale.setScalar(energyScale);v.selection.position.set(b.x,b.y,.31);v.selection.visible=b.id===sim.selectedId;v.label.position.set(b.x,b.y+.6,.42);v.label.visible=b.id===sim.selectedId;});
}

function updateTransientVfx(dt:number){if(dt<=0)return;for(const pulse of pulsePool){if(pulse.life<=0)continue;pulse.life=Math.max(0,pulse.life-dt);const progress=1-pulse.life/pulse.duration;pulse.mesh.scale.setScalar(.1+pulse.radius*progress);pulse.material.opacity=Math.max(0,Math.sin(Math.PI*(.12+.78*progress))*.72);if(pulse.life===0){pulse.mesh.visible=false;pulse.material.opacity=0;}}for(const p of particles){if(p.life<=0)continue;p.life=Math.max(0,p.life-dt);p.mesh.position.x+=p.vx*dt;p.mesh.position.y+=p.vy*dt;const decay=Math.pow(.985,dt*60);p.vx*=decay;p.vy*=decay;(p.mesh.material as THREE.MeshBasicMaterial).opacity=Math.max(0,p.life/p.max);}}

let viewport={left:0,bottom:0,width:1,height:1};function resize(){const w=window.innerWidth,h=window.innerHeight;renderer.setSize(w,h,false);renderer.setPixelRatio(Math.min(1.5,window.devicePixelRatio||1));const ratio=1.5;const cssW=Math.min(w,h*ratio);const cssH=cssW/ratio;const top=Math.max(0,(h-cssH)*.48);viewport={left:(w-cssW)/2,bottom:h-top-cssH,width:cssW,height:cssH};camera.left=-12;camera.right=12;camera.top=8;camera.bottom=-8;camera.updateProjectionMatrix();}window.addEventListener('resize',resize);resize();
function toWorld(e:PointerEvent){const r=canvas.getBoundingClientRect();const px=e.clientX-viewport.left,py=e.clientY-(r.height-(viewport.bottom+viewport.height));return {x:((px/viewport.width)*24)-12,y:8-((py/viewport.height)*16)};}
function selectNearest(x:number,y:number):Branch|undefined{return sim.branches.filter(b=>b.alive).map(b=>({b,d:Math.hypot(b.x-x,b.y-y)})).sort((a,c)=>a.d-c.d)[0]?.b;}
let pointerDown=false,lastAimTick=-10;
canvas.addEventListener('pointerdown',e=>{if(sim.paused||sim.finished)return;canvas.setPointerCapture(e.pointerId);pointerDown=true;const p=toWorld(e);const near=selectNearest(p.x,p.y);if(near&&Math.hypot(near.x-p.x,near.y-p.y)<1.35)sim.selectedId=near.id;if(sim.selected)sim.aim(p.x,p.y);drawHud(true);});
canvas.addEventListener('pointermove',e=>{if(!pointerDown||!sim.selected)return;if(sim.tick-lastAimTick>=4){const p=toWorld(e);sim.aim(p.x,p.y);lastAimTick=sim.tick;}});canvas.addEventListener('pointerup',()=>pointerDown=false);canvas.addEventListener('pointercancel',()=>pointerDown=false);
function cast(){if(!sim.cast()){notify(sim.activeCount?'Only one initial cast per performance':'Cast unavailable');return;}center.textContent='';drawHud(true);playTone(520);}
function split(){if(!sim.split())notify(sim.activeCount>=MAX_BRANCHES?'Branch limit reached':'Select an active branch with at least 10 energy');else{notify('Split · 7 energy operation cost');drawHud(true);playTone(790);}}
function merge(){if(!sim.merge())notify('No compatible branch within merge range');else{notify('Merged · 5% energy operation loss');drawHud(true);playTone(440);}}
$('castButton').addEventListener('click',cast);$('splitButton').addEventListener('click',split);$('mergeButton').addEventListener('click',merge);$('resetButton').addEventListener('click',()=>{sim.reset(sim.mode);$('app').classList.remove('paused','finished');center.textContent='';notify('Performance reset');drawHud();});
$('arcadeMode').addEventListener('click',()=>{sim.reset('arcade');$('app').classList.remove('paused','finished');center.textContent='';$('arcadeMode').classList.add('active');$('practiceMode').classList.remove('active');drawHud();});$('practiceMode').addEventListener('click',()=>{sim.reset('practice');$('app').classList.remove('paused','finished');center.textContent='PRACTICE · NO TIME LIMIT';$('practiceMode').classList.add('active');$('arcadeMode').classList.remove('active');drawHud();});
function togglePause(){if(sim.finished)return;sim.paused=!sim.paused;$('app').classList.toggle('paused',sim.paused);}
$('pauseButton').addEventListener('click',togglePause);
$('slowToggle').addEventListener('change',e=>sim.setSetting('slowPractice',(e.target as HTMLInputElement).checked));$('assistToggle').addEventListener('change',e=>sim.setSetting('aimAssist',(e.target as HTMLInputElement).checked));$('motionToggle').addEventListener('change',e=>sim.setSetting('reducedMotion',(e.target as HTMLInputElement).checked));
const setAudio=(enabled:boolean)=>{aimSound=enabled;($('audioToggle') as HTMLInputElement).checked=enabled;$('soundToggle').innerHTML=enabled?'♫ <span>ON</span>':'♫ <span>OFF</span>';};$('soundToggle').addEventListener('click',()=>setAudio(!aimSound));$('audioToggle').addEventListener('change',e=>setAudio((e.target as HTMLInputElement).checked));$('volume').addEventListener('input',e=>{if(audioGain)audioGain.gain.value=Number((e.target as HTMLInputElement).value)*.08;});
function cycleSelection(direction:number){const live=sim.branches.filter(b=>b.alive);if(!live.length)return;let i=live.findIndex(b=>b.id===sim.selectedId);i=(i+direction+live.length)%live.length;sim.selectedId=live[i].id;drawHud(true);}
window.addEventListener('keydown',e=>{if((e.target as HTMLElement).matches('input,textarea,select'))return;if(e.code==='Space'){e.preventDefault();cast();}else if(e.key.toLowerCase()==='q')cycleSelection(-1);else if(e.key.toLowerCase()==='e')cycleSelection(1);else if(e.key.toLowerCase()==='s')split();else if(e.key.toLowerCase()==='m')merge();else if(e.key.toLowerCase()==='r'){sim.reset(sim.mode);$('app').classList.remove('paused','finished');center.textContent='';drawHud();}else if(e.key==='Escape'){if(sim.paused)togglePause();else if(pointerDown||(sim.selected&&sim.selected.desiredAngle!==null)){pointerDown=false;sim.cancel();notify('Aim cancelled');}else togglePause();}else if(e.key==='ArrowLeft'){e.preventDefault();sim.turn(-1);}else if(e.key==='ArrowRight'){e.preventDefault();sim.turn(1);}else if(e.key==='ArrowUp'){e.preventDefault();sim.boost(1);}else if(e.key==='ArrowDown'){e.preventDefault();sim.boost(-1);}});
$('exportButton').addEventListener('click',()=>{const data=JSON.stringify(sim.exportEvents(),null,2);const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`aethervfx-performance-${sim.seed}-${Date.now()}.json`;a.click();URL.revokeObjectURL(url);notify('Performance event JSON exported');});
$('importFile').addEventListener('change',async e=>{const file=(e.target as HTMLInputElement).files?.[0];if(!file)return;try{const data=JSON.parse(await file.text());const allowed=new Set(['cast','split','merge','aim','turn','boost','cancel','setting']);const rawSettings=data.settings??{};if(data.format!=='aethervfx-performance-v1'||!Array.isArray(data.events)||data.events.length>20000||data.seed!==sim.seed||data.fixedStep!==FIXED_DT||!['arcade','practice'].includes(data.mode)||!rawSettings||typeof rawSettings!=='object'||Array.isArray(rawSettings)||![rawSettings.slowPractice,rawSettings.aimAssist,rawSettings.reducedMotion].every(v=>v===undefined||typeof v==='boolean'))throw new Error('Unsupported event format');const settings={slowPractice:rawSettings.slowPractice??false,aimAssist:rawSettings.aimAssist??false,reducedMotion:rawSettings.reducedMotion??false};for(const ev of data.events){if(!Number.isInteger(ev.tick)||ev.tick<1||ev.tick>100000||!allowed.has(ev.action)||('branchId'in ev&&!Number.isInteger(ev.branchId))||(['x','y','value'].some(k=>k in ev&&!Number.isFinite(ev[k])))||(ev.action==='setting'&&(!['slowPractice','aimAssist','reducedMotion'].includes(ev.setting)||typeof ev.enabled!=='boolean')))throw new Error('Invalid event');}sim.loadReplay(data.events as PerformanceEvent[],settings,data.mode);$('arcadeMode').classList.toggle('active',data.mode==='arcade');$('practiceMode').classList.toggle('active',data.mode==='practice');($('slowToggle') as HTMLInputElement).checked=sim.slowPractice;($('assistToggle') as HTMLInputElement).checked=sim.aimAssist;($('motionToggle') as HTMLInputElement).checked=sim.reducedMotion;$('app').classList.remove('paused','finished');center.textContent='REPLAY · INPUT EVENTS';notify('Deterministic event replay started');drawHud(true);}catch{notify('Could not read AetherVFX event JSON');}});

let lastFrame=performance.now(),accumulator=0;function animate(now:number){const frameStart=performance.now();requestAnimationFrame(animate);const wallDelta=Math.min(.1,(now-lastFrame)/1000);lastFrame=now;let visualDelta=0;if(!sim.paused&&!sim.finished){accumulator+=wallDelta;let steps=0;while(accumulator>=FIXED_DT&&steps<8){visualDelta+=sim.step();accumulator-=FIXED_DT;steps++;}if(steps===8)accumulator=0;}updateTransientVfx(visualDelta);syncVisuals(sim.clock.simulationTime);drawHud();renderer.setScissorTest(true);renderer.setViewport(viewport.left,viewport.bottom,viewport.width,viewport.height);renderer.setScissor(viewport.left,viewport.bottom,viewport.width,viewport.height);renderer.render(scene,camera);frameSamples.push(performance.now()-frameStart);if(frameSamples.length>600)frameSamples.shift();}
requestAnimationFrame(animate);drawHud();
