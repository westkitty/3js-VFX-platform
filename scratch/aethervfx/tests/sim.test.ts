import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FIXED_DT, SpellSimulation, validatePerformanceRecording } from '../src/sim';

const close = (a: number, b: number, eps = 1e-7) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('split explicitly spends energy without creating it; branch cap is enforced', () => {
  const sim = new SpellSimulation();
  assert.equal(sim.cast(), true); sim.step();
  const parent = sim.selected!;
  const energy = parent.energy;
  assert.equal(sim.split(), true);
  close(sim.remainingEnergy + sim.spentEnergy, energy);
  close(sim.remainingEnergy, 93);
  assert.equal(sim.activeCount, 2);
  while (sim.activeCount < 8) {
    const candidate = sim.branches.filter(b => b.alive && b.energy >= 10).sort((a,b)=>b.energy-a.energy)[0];
    assert.ok(candidate, 'enough energy is available to fill the branch budget');
    sim.selectedId = candidate.id;
    assert.equal(sim.split(), true);
  }
  assert.equal(sim.activeCount, 8);
  assert.equal(sim.split(), false);
  close(sim.remainingEnergy + sim.spentEnergy, energy);
});

test('steering changes integrated trajectory with bounded turn rate; acceleration stays capped', () => {
  const straight = new SpellSimulation(); const redirected = new SpellSimulation();
  straight.cast(); redirected.cast(); straight.step(); redirected.step();
  redirected.aim(-5, 6);
  const startHeading = Math.atan2(redirected.selected!.vy, redirected.selected!.vx);
  for (let i = 0; i < 30; i++) { straight.step(); redirected.step(); }
  const endHeading = Math.atan2(redirected.selected!.vy, redirected.selected!.vx);
  assert.ok(Math.abs(endHeading - startHeading) <= 2.55 * 0.5 + 0.01);
  assert.ok(Math.hypot(straight.selected!.x - redirected.selected!.x, straight.selected!.y - redirected.selected!.y) > 0.2);
  redirected.boost(1);
  const speed = Math.hypot(redirected.selected!.vx, redirected.selected!.vy);
  redirected.step();
  assert.ok(Math.hypot(redirected.selected!.vx, redirected.selected!.vy) - speed <= 1.5 / 60 + 1e-6);
});

test('merge uses compatible nearby branches, changes path, and accounts for its loss', () => {
  const sim = new SpellSimulation(); sim.cast(); sim.step(); sim.split();
  const [a,b] = sim.branches.filter(x=>x.alive);
  a.x=0; a.y=0; b.x=1; b.y=.2;
  a.vx=4; a.vy=0; b.vx=0; b.vy=4;
  const beforeX=(a.x*a.energy+b.x*b.energy)/(a.energy+b.energy);
  const beforeY=(a.y*a.energy+b.y*b.energy)/(a.energy+b.energy);
  sim.selectedId=a.id;
  assert.equal(sim.merge(),true);
  assert.equal(sim.activeCount,1);
  close(sim.remainingEnergy + sim.spentEnergy,100);
  close(sim.selected!.x,beforeX); close(sim.selected!.y,beforeY);
  assert.ok(Math.abs(sim.selected!.vx-4)>0.1 && Math.abs(sim.selected!.vy)>0.1);
});

test('targets only activate on a geometric collision with sufficient energy', () => {
  const sim = new SpellSimulation(); sim.cast(); sim.step();
  const branch=sim.selected!; const target=sim.targets.find(t=>t.id==='Gale')!;
  branch.x=target.x-.08;branch.y=target.y;branch.vx=0;branch.vy=0;branch.energy=target.required-1;branch.speedTarget=2.4;
  const total=sim.remainingEnergy+sim.spentEnergy;
  sim.step();
  assert.equal(target.activated,false);
  assert.equal(sim.activations.length,0);
  close(sim.remainingEnergy+sim.spentEnergy,total);
});

test('valid impact scores only after the segment intersects the resonator', () => {
  const sim = new SpellSimulation();sim.cast();sim.step();
  const branch=sim.selected!;const target=sim.targets.find(t=>t.id==='Aether')!;
  branch.x=target.x-.12;branch.y=target.y;branch.vx=2;branch.vy=0;branch.speedTarget=2;sim.spentEnergy+=branch.energy-40;branch.energy=40;
  sim.step();
  assert.equal(target.activated,true);
  assert.equal(sim.activations.length,1);
  assert.ok(sim.score>0);
  const scar=[target.x,target.y];
  for(let i=0;i<12;i++)sim.step();
  close(target.x,scar[0]);close(target.y,scar[1]);
  assert.equal(target.activationX,scar[0]);assert.equal(target.activationY,scar[1]);
  close(sim.remainingEnergy+sim.spentEnergy,100);
});

test('event export replays simulation outcomes deterministically', () => {
  const first=new SpellSimulation();first.cast();first.step();
  for(let i=0;i<8;i++)first.step();
  first.aim(-3,5);
  first.step();first.step();
  first.split();
  for(let i=0;i<78;i++)first.step();
  const result=first.exportEvents();
  const replay=new SpellSimulation();replay.loadReplay(result.events,result.settings);
  for(let i=0;i<89;i++)replay.step();
  assert.deepEqual(replay.activations,first.activations);
  assert.equal(replay.score,first.score);
  assert.deepEqual(replay.branches.map(b=>({id:b.id,alive:b.alive,x:+b.x.toFixed(8),y:+b.y.toFixed(8),energy:+b.energy.toFixed(8)})),first.branches.map(b=>({id:b.id,alive:b.alive,x:+b.x.toFixed(8),y:+b.y.toFixed(8),energy:+b.energy.toFixed(8)})));
});

test('replay preserves seeded split effects as well as physics state', () => {
  const first=new SpellSimulation();let firstEffects=0;first.onEffect=()=>{first.rng.next();firstEffects++;};
  first.cast();first.step();first.split();
  const recording=first.exportEvents();
  const replay=new SpellSimulation();let replayEffects=0;replay.onEffect=()=>{replay.rng.next();replayEffects++;};
  replay.loadReplay(recording.events,recording.settings);replay.step();replay.step();
  assert.equal(firstEffects,2);assert.equal(replayEffects,firstEffects);
  close(replay.rng.next(),first.rng.next());
});

test('replay carries practice pace and aim-assist settings', () => {
  const first=new SpellSimulation();first.slowPractice=true;first.aimAssist=true;first.reset('practice');first.cast();
  for(let i=0;i<120;i++)first.step();
  const recording=first.exportEvents();
  const replay=new SpellSimulation();replay.loadReplay(recording.events,recording.settings,recording.mode);
  for(let i=0;i<120;i++)replay.step();
  assert.equal(replay.clock.timeScale,.5);assert.equal(replay.aimAssist,true);
  close(replay.elapsed,first.elapsed);
  close(replay.selected!.x,first.selected!.x);close(replay.selected!.y,first.selected!.y);
});

test('mid-run assist changes are timestamped and replayed at the same fixed step', () => {
  const first=new SpellSimulation();first.cast();for(let i=0;i<12;i++)first.step();
  first.setSetting('aimAssist',true);for(let i=0;i<100;i++)first.step();
  const recording=first.exportEvents();
  assert.equal(recording.settings.aimAssist,false);
  assert.ok(recording.events.some(e=>e.action==='setting'&&e.setting==='aimAssist'&&e.enabled===true));
  const replay=new SpellSimulation();replay.loadReplay(recording.events,recording.settings);for(let i=0;i<112;i++)replay.step();
  close(replay.selected!.x,first.selected!.x);close(replay.selected!.y,first.selected!.y);
});

test('editable performance event JSON completes a successful normal-input run and replays identically', () => {
  const path=fileURLToPath(new URL('../events/successful-run.json',import.meta.url));
  const sequence=JSON.parse(readFileSync(path,'utf8'));
  const sim=new SpellSimulation();sim.loadReplay(sequence.events,sequence.settings);
  for(let i=0;i<320;i++)sim.step();
  assert.deepEqual(sim.activations.map(a=>a.targetId),['Cinder','Aether','Gale','Tide']);
  assert.equal(sim.score,sequence.score);
  assert.deepEqual(sim.activations,sequence.activations);
  assert.equal(sim.spentEnergy,100);
  assert.equal(sim.remainingEnergy,0);
  close(sim.efficiency,94);
  assert.equal(sim.events.length,sequence.events.length);
});

test('interactive first-person cast recording reaches and deterministically replays all four resonators', () => {
  const path=fileURLToPath(new URL('../events/first-person-run.json',import.meta.url));
  const tape=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(validatePerformanceRecording(tape,18472),true);
  const cast=tape.events.find((event:{action:string})=>event.action==='cast');
  assert.ok(Number.isFinite(cast.x)&&Number.isFinite(cast.y)&&Number.isFinite(cast.value));
  const run=()=>{const sim=new SpellSimulation();sim.loadReplay(tape.events,tape.settings,tape.mode);for(let i=0;i<400;i++)sim.step();return sim;};
  const first=run(),again=run();
  assert.deepEqual(first.activations.map(a=>({tick:a.tick,targetId:a.targetId,branchId:a.branchId,energy:a.energy})),tape.activations.map((a:{tick:number;targetId:string;branchId:number;energy:number})=>({tick:a.tick,targetId:a.targetId,branchId:a.branchId,energy:a.energy})));
  assert.deepEqual(again.activations,first.activations);first.activations.forEach((a,i)=>close(a.precision,tape.activations[i].precision,1e-10));
  assert.equal(first.score,tape.score);assert.equal(first.score,638);close(first.efficiency,94);
});

test('retired branch records are reclaimed across repeated split/merge operations', () => {
  const sim=new SpellSimulation();sim.cast();sim.step();
  let cycles=0;
  while(sim.selected&&sim.selected.energy>=10){
    assert.equal(sim.split(),true);
    for(const branch of sim.branches){branch.x=0;branch.y=0;branch.vx=4;branch.vy=0;}
    assert.equal(sim.merge(),true);
    cycles++;
    assert.equal(sim.branches.length,sim.activeCount);
    assert.ok(sim.branches.length<=2,'only current projectiles remain resident');
  }
  assert.ok(cycles>=5,'the sequence sustains repeated authored operations');
  close(sim.remainingEnergy+sim.spentEnergy,100);
});

test('aimed first-person casts preserve their wand origin and heading in replay', () => {
  const first=new SpellSimulation();assert.equal(first.cast({x:.35,y:-.25,angle:Math.PI/3}),true);first.step();
  const tape=first.exportEvents();assert.deepEqual(tape.events[0],{tick:1,action:'cast',x:.35,y:-.25,value:Math.PI/3});
  const replay=new SpellSimulation();replay.loadReplay(tape.events,tape.settings,tape.mode);replay.step();
  close(replay.selected!.x,first.selected!.x);close(replay.selected!.y,first.selected!.y);close(replay.selected!.vx,first.selected!.vx);close(replay.selected!.vy,first.selected!.vy);
  assert.equal(validatePerformanceRecording(tape,first.seed),true);
});

test('aim assistance respects the deliberate first-person cast bearing before correcting', () => {
  const sim=new SpellSimulation();sim.aimAssist=true;assert.equal(sim.cast({x:.2,y:-.4,angle:0}),true);
  for(let i=0;i<20;i++)sim.step();
  assert.ok(sim.selected!.vx>5.39);assert.ok(Math.abs(sim.selected!.vy)<1e-8);
});

test('replay validation rejects malformed actions and unreachable arcade timestamps', () => {
  const valid={format:'aethervfx-performance-v1',seed:18472,mode:'arcade',fixedStep:FIXED_DT,settings:{slowPractice:false,aimAssist:false,reducedMotion:false},events:[{tick:1,action:'cast'}]};
  assert.equal(validatePerformanceRecording(valid,18472),true);
  assert.equal(validatePerformanceRecording({...valid,events:[{tick:1,action:'aim',x:0,y:0}]},18472),false);
  assert.equal(validatePerformanceRecording({...valid,events:[{tick:7201,action:'cast'}]},18472),false);
  assert.equal(validatePerformanceRecording({...valid,mode:'practice',events:[{tick:100000,action:'cast'}]},18472),true);
  assert.equal(validatePerformanceRecording({...valid,seed:18473},18472),false);
  assert.equal(validatePerformanceRecording({...valid,settings:{aimAssist:'yes'}},18472),false);
  assert.equal(validatePerformanceRecording({...valid,settings:{slowPractice:false,aimAssist:false}},18472),false);
  assert.equal(validatePerformanceRecording(null,18472),false);
});

test('practice and paused clock behavior are deterministic and independent of wall time', () => {
  const sim=new SpellSimulation();sim.slowPractice=true;sim.reset('practice');
  assert.equal(sim.clock.timeScale,.5);
  sim.paused=true;sim.step();assert.equal(sim.tick,0);
  sim.paused=false;sim.step();close(sim.elapsed,1/120);
  assert.equal(sim.finished,false);
});
