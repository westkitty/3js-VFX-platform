import { EngineClock } from '../../../src/core/EngineClock';
import { SeededRandom } from '../../../src/core/SeededRandom';

export const FIXED_DT = 1 / 60;
export const MAX_BRANCHES = 8;
export const ARENA = { width: 24, height: 16 };
export type Mode = 'arcade' | 'practice';
export type Action = 'cast' | 'split' | 'merge' | 'aim' | 'turn' | 'boost' | 'cancel' | 'setting';
export type ReplaySettingKey = keyof ReplaySettings;
export interface Branch {
  id: number; energy: number; x: number; y: number; vx: number; vy: number;
  age: number; alive: boolean; desiredAngle: number | null; assistDelay?: number; parent?: number; speedTarget: number; trail: Array<[number, number]>;
}
export interface Resonator {
  id: string; x: number; y: number; radius: number; required: number; phase: number; speed: number; orbit: number;
  activated: boolean; activationTick?: number; activationX?: number; activationY?: number;
}
export interface PerfSample { tick: number; updateMs: number }
export interface PerformanceEvent {
  tick: number; action: Action; branchId?: number; x?: number; y?: number; value?: number; setting?: ReplaySettingKey; enabled?: boolean;
}
export interface Activation { tick: number; targetId: string; branchId: number; energy: number; precision: number }
export interface ReplaySettings { slowPractice: boolean; aimAssist: boolean; reducedMotion: boolean }
export interface PerformanceRecording { format: 'aethervfx-performance-v1'; seed: number; mode: Mode; fixedStep: number; settings: ReplaySettings; events: PerformanceEvent[]; activations?: Activation[]; score?: number }

export function validatePerformanceRecording(value: unknown, expectedSeed: number): value is PerformanceRecording {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Partial<PerformanceRecording>;
  if (data.format !== 'aethervfx-performance-v1' || data.seed !== expectedSeed || data.fixedStep !== FIXED_DT || (data.mode !== 'arcade' && data.mode !== 'practice')) return false;
  if (!Array.isArray(data.events) || data.events.length > 20000) return false;
  const settings = data.settings;
  if (!settings || typeof settings !== 'object' || Array.isArray(settings) || typeof settings.slowPractice !== 'boolean' || typeof settings.aimAssist !== 'boolean' || typeof settings.reducedMotion !== 'boolean') return false;
  const maxTick = data.mode === 'arcade' ? 120 * 60 : 100000;
  const actions = new Set<Action>(['cast', 'split', 'merge', 'aim', 'turn', 'boost', 'cancel', 'setting']);
  for (const candidate of data.events as unknown[]) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
    const event = candidate as Partial<PerformanceEvent>;
    if (!Number.isInteger(event.tick) || event.tick! < 1 || event.tick! > maxTick || !actions.has(event.action as Action)) return false;
    if (event.action === 'cast') {
      if ((event.x === undefined) !== (event.y === undefined) || [event.x, event.y, event.value].some(v => v !== undefined && !Number.isFinite(v))) return false;
      continue;
    }
    if (event.action === 'setting') {
      if (!['slowPractice', 'aimAssist', 'reducedMotion'].includes(String(event.setting)) || typeof event.enabled !== 'boolean') return false;
      continue;
    }
    if (!Number.isInteger(event.branchId) || event.branchId! < 1) return false;
    if (event.action === 'aim') {
      if (!Number.isFinite(event.x) || !Number.isFinite(event.y)) return false;
    } else if (event.action === 'turn' || event.action === 'boost') {
      if (!Number.isFinite(event.value)) return false;
    }
  }
  return true;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const distanceToSegment = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / Math.max(1e-9, dx * dx + dy * dy), 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

export class SpellSimulation {
  readonly clock = new EngineClock({ fixedStep: FIXED_DT, maxDelta: FIXED_DT });
  readonly seed: number;
  readonly rng: SeededRandom;
  readonly branches: Branch[] = [];
  readonly targets: Resonator[] = [];
  readonly events: PerformanceEvent[] = [];
  readonly activations: Activation[] = [];
  readonly perfSamples: PerfSample[] = [];
  mode: Mode = 'arcade';
  slowPractice = false;
  aimAssist = false;
  reducedMotion = false;
  initialSettings: ReplaySettings = { slowPractice: false, aimAssist: false, reducedMotion: false };
  selectedId: number | null = null;
  tick = 0;
  score = 0;
  precision = 0;
  chain = 0;
  bestChain = 0;
  productiveEnergy = 0;
  spentEnergy = 0;
  get efficiency(): number { return this.spentEnergy > 0 ? clamp(100 * this.productiveEnergy / this.spentEnergy, 0, 100) : 100; }
  elapsed = 0;
  remaining = 120;
  paused = false;
  finished = false;
  nextId = 1;
  hasCast = false;
  replaying = false;
  replayQueue: PerformanceEvent[] = [];
  onEffect?: (x: number, y: number, strength: number) => void;

  constructor(seed = 18472) {
    this.seed = seed;
    this.rng = new SeededRandom(seed);
    this.reset('arcade');
  }

  reset(mode: Mode = this.mode): void {
    this.mode = mode;
    this.clock.reset();
    this.clock.timeScale = 1;
    this.rng.reset(this.seed);
    this.branches.splice(0);
    this.targets.splice(0);
    this.events.splice(0);
    this.activations.splice(0);
    this.perfSamples.splice(0);
    this.tick = this.score = this.precision = this.chain = this.bestChain = this.productiveEnergy = this.spentEnergy = this.elapsed = 0;
    this.remaining = 120;
    this.finished = this.paused = this.replaying = false;
    this.nextId = 1;
    this.hasCast = false;
    this.selectedId = null;
    this.replayQueue = [];
    this.initialSettings = { slowPractice: this.slowPractice, aimAssist: this.aimAssist, reducedMotion: this.reducedMotion };
    this.clock.timeScale = this.slowPractice && mode === 'practice' ? 0.5 : 1;
    const specs = [
      ['Cinder', -1.8, 2.4, 0.72, 20, 0.2, 0.47, 0.65],
      ['Tide', 3.1, -2.5, 0.83, 24, 1.8, 0.35, 0.82],
      ['Gale', 6.7, 2.3, 0.76, 32, 3.3, 0.29, 0.68],
      ['Aether', 1.5, 5.2, 0.64, 18, 5.0, 0.24, 0.48],
    ] as const;
    for (const [id, x, y, radius, required, phase, speed, orbit] of specs) {
      this.targets.push({ id, x, y, radius, required, phase, speed, orbit, activated: false });
    }
  }

  get selected(): Branch | undefined { return this.branches.find(b => b.id === this.selectedId && b.alive); }
  get activeCount(): number { return this.branches.reduce((n, b) => n + Number(b.alive), 0); }
  get liveTargets(): Resonator[] { return this.targets.filter(t => !t.activated); }
  get remainingEnergy(): number { return this.branches.filter(b => b.alive).reduce((sum, b) => sum + b.energy, 0); }

  step(): number {
    if (this.paused || this.finished) return 0;
    const started = performance.now();
    const nextTick = this.tick + 1;
    if (this.replaying) {
      while (this.replayQueue[0]?.tick <= nextTick) {
        const event = this.replayQueue.shift()!;
        this.execute(event);
      }
      if (this.replayQueue.length === 0) this.replaying = false;
    }
    const frame = this.clock.step(FIXED_DT);
    const dt = frame.simulationDeltaSeconds;
    this.tick = nextTick;
    this.elapsed += dt;
    if (this.mode === 'arcade') this.remaining = Math.max(0, 120 - this.elapsed);
    this.updateTargets();
    for (const branch of this.branches) if (branch.alive) this.updateBranch(branch, dt);
    // Bound simulation work by live projectiles instead of accumulating lifetime split history.
    let write = 0;
    for (const branch of this.branches) if (branch.alive) this.branches[write++] = branch;
    this.branches.length = write;
    if (this.mode === 'arcade' && this.remaining <= 0) this.finished = true;
    this.perfSamples.push({ tick: this.tick, updateMs: performance.now() - started });
    if (this.perfSamples.length > 600) this.perfSamples.shift();
    return dt;
  }

  cast(origin?: { x: number; y: number; angle: number }): boolean {
    return this.perform({ tick: this.tick + 1, action: 'cast', ...(origin ? { x: origin.x, y: origin.y, value: origin.angle } : {}) });
  }
  split(): boolean {
    const b = this.selected;
    return b ? this.perform({ tick: this.tick + 1, action: 'split', branchId: b.id }) : false;
  }
  merge(): boolean {
    const b = this.selected;
    return b ? this.perform({ tick: this.tick + 1, action: 'merge', branchId: b.id }) : false;
  }
  aim(x: number, y: number): boolean {
    const b = this.selected;
    return b ? this.perform({ tick: this.tick + 1, action: 'aim', branchId: b.id, x, y }) : false;
  }
  turn(direction: number): boolean {
    const b = this.selected;
    return b ? this.perform({ tick: this.tick + 1, action: 'turn', branchId: b.id, value: direction }) : false;
  }
  boost(amount: number): boolean {
    const b = this.selected;
    return b ? this.perform({ tick: this.tick + 1, action: 'boost', branchId: b.id, value: amount }) : false;
  }
  setSetting(setting: ReplaySettingKey, enabled: boolean): boolean {
    const current = setting === 'slowPractice' ? this.slowPractice : setting === 'aimAssist' ? this.aimAssist : this.reducedMotion;
    return current === enabled || this.perform({ tick: this.tick + 1, action: 'setting', setting, enabled });
  }
  cancel(): void {
    const b = this.selected;
    if (b) { b.desiredAngle = null; this.record({ tick: this.tick + 1, action: 'cancel', branchId: b.id }); }
  }

  private perform(event: PerformanceEvent): boolean {
    if (this.paused || this.finished) return false;
    const ok = this.execute(event);
    if (ok && !this.replaying) this.record(event);
    return ok;
  }

  private record(event: PerformanceEvent): void { this.events.push({ ...event, tick: Math.max(1, event.tick) }); }

  private execute(event: PerformanceEvent): boolean {
    if (event.action === 'cast') {
      if (this.hasCast || this.activeCount >= MAX_BRANCHES) return false;
      this.hasCast = true;
      const x = Number.isFinite(event.x) ? clamp(event.x!, -ARENA.width/2, ARENA.width/2) : -10.5;
      const y = Number.isFinite(event.y) ? clamp(event.y!, -ARENA.height/2, ARENA.height/2) : 0;
      const angle = Number.isFinite(event.value) ? event.value! : 0;
      const branch: Branch = { id: this.nextId++, energy: 100, x, y, vx: Math.cos(angle) * 5.4, vy: Math.sin(angle) * 5.4, speedTarget: 5.4, age: 0, alive: true, desiredAngle: null, assistDelay: Number.isFinite(event.value) ? 0.7 : 0, trail: [[x, y]] };
      this.branches.push(branch); this.selectedId = branch.id; this.onEffect?.(x, y, 0.95); return true;
    }
    if (event.action === 'setting') {
      if (!event.setting || typeof event.enabled !== 'boolean') return false;
      if (event.setting === 'slowPractice') { this.slowPractice = event.enabled; if (this.mode === 'practice') this.clock.timeScale = event.enabled ? 0.5 : 1; }
      else if (event.setting === 'aimAssist') this.aimAssist = event.enabled;
      else if (event.setting === 'reducedMotion') this.reducedMotion = event.enabled;
      else return false;
      return true;
    }
    const b = this.branches.find(branch => branch.id === event.branchId && branch.alive);
    if (!b) return false;
    this.selectedId = b.id;
    if (event.action === 'aim') {
      if (!Number.isFinite(event.x) || !Number.isFinite(event.y)) return false;
      b.desiredAngle = Math.atan2(clamp(event.y!, -ARENA.height/2, ARENA.height/2) - b.y, clamp(event.x!, -ARENA.width/2, ARENA.width/2) - b.x); b.assistDelay = 0.35; return true;
    }
    if (event.action === 'turn') {
      b.desiredAngle = (b.desiredAngle ?? Math.atan2(b.vy, b.vx)) + clamp(event.value ?? 0, -1, 1) * 0.23; b.assistDelay = 0.35; return true;
    }
    if (event.action === 'boost') {
      const amount = clamp(event.value ?? 0, -1, 1) * 0.8;
      b.speedTarget = clamp((b.speedTarget ?? Math.hypot(b.vx, b.vy)) + amount, 2.4, 7.8); return true;
    }
    if (event.action === 'cancel') { b.desiredAngle = null; return true; }
    if (event.action === 'split') {
      if (this.activeCount >= MAX_BRANCHES || b.energy < 10) return false;
      const cost = 7;
      const remaining = b.energy - cost;
      const childEnergy = remaining / 2;
      const base = b.desiredAngle ?? Math.atan2(b.vy, b.vx);
      const speed = clamp(Math.hypot(b.vx, b.vy), 3.2, 7.4);
      b.alive = false;
      const retiredIndex = this.branches.indexOf(b);
      if (retiredIndex >= 0) this.branches.splice(retiredIndex, 1);
      for (const sign of [-1, 1]) {
        const id = this.nextId++;
        const angle = base + sign * 0.17;
        this.branches.push({ id, parent: b.id, energy: childEnergy, x: b.x, y: b.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, speedTarget: b.speedTarget, age: b.age, alive: true, desiredAngle: b.desiredAngle, assistDelay: b.assistDelay, trail: [...b.trail] });
      }
      b.energy = 0;
      this.selectedId = this.nextId - 2;
      this.spentEnergy += cost;
      this.onEffect?.(b.x, b.y, 0.7);
      return true;
    }
    if (event.action === 'merge') {
      const candidates = this.branches.filter(o => o.alive && o.id !== b.id && Math.hypot(o.x - b.x, o.y - b.y) <= 2.4 && Math.abs(angleDelta(Math.atan2(b.vy, b.vx), Math.atan2(o.vy, o.vx))) <= Math.PI * 0.65);
      candidates.sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));
      const other = candidates[0];
      if (!other) return false;
      const combined = b.energy + other.energy;
      const loss = combined * 0.05;
      const vx = (b.vx * b.energy + other.vx * other.energy) / combined;
      const vy = (b.vy * b.energy + other.vy * other.energy) / combined;
      const speedTarget = (b.speedTarget * b.energy + other.speedTarget * other.energy) / combined;
      b.x = (b.x * b.energy + other.x * other.energy) / combined;
      b.y = (b.y * b.energy + other.y * other.energy) / combined;
      b.energy = combined - loss;
      b.vx = vx; b.vy = vy; b.speedTarget = speedTarget; b.desiredAngle = null; b.assistDelay = Math.max(b.assistDelay ?? 0, other.assistDelay ?? 0);
      b.trail = [...b.trail.slice(-35), ...other.trail.slice(-35)];
      other.alive = false; other.energy = 0;
      const retiredIndex = this.branches.indexOf(other);
      if (retiredIndex >= 0) this.branches.splice(retiredIndex, 1);
      this.spentEnergy += loss;
      this.onEffect?.(b.x, b.y, 0.9);
      return true;
    }
    return false;
  }

  private updateTargets(): void {
    const t = this.elapsed;
    for (const target of this.targets) {
      // An answered resonator leaves a stationary scar at the exact point of contact.
      if (target.activated) continue;
      target.x = Math.cos(t * target.speed + target.phase) * target.orbit + (target.id === 'Cinder' ? -1.8 : target.id === 'Gale' ? 6.6 : target.id === 'Aether' ? 1.4 : 3.1);
      target.y = Math.sin(t * target.speed * 1.27 + target.phase) * target.orbit * 1.14 + (target.id === 'Cinder' ? 2.1 : target.id === 'Gale' ? 2.2 : target.id === 'Aether' ? 5 : -2.4);
    }
  }

  private updateBranch(b: Branch, dt: number): void {
    b.assistDelay = Math.max(0, (b.assistDelay ?? 0) - dt);
    if (b.desiredAngle !== null) {
      const angle = Math.atan2(b.vy, b.vx);
      const delta = clamp(angleDelta(angle, b.desiredAngle), -2.55 * dt, 2.55 * dt);
      const speed = Math.hypot(b.vx, b.vy);
      b.vx = Math.cos(angle + delta) * speed; b.vy = Math.sin(angle + delta) * speed;
      if (Math.abs(angleDelta(angle + delta, b.desiredAngle)) < 0.025) b.desiredAngle = null;
    }
    if (this.aimAssist && b.desiredAngle === null && (b.assistDelay ?? 0) <= 0) {
      const target = this.liveTargets.sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y))[0];
      if (target && target.required <= b.energy + 3) b.desiredAngle = Math.atan2(target.y - b.y, target.x - b.x);
    }
    // Smooth, bounded acceleration dissipates energy very slightly over travel time.
    const currentSpeed = Math.hypot(b.vx, b.vy);
    const speed = currentSpeed + clamp(b.speedTarget - currentSpeed, -1.5 * dt, 1.5 * dt);
    const angle = Math.atan2(b.vy, b.vx);
    b.vx = Math.cos(angle) * speed; b.vy = Math.sin(angle) * speed;
    const ax = b.x, ay = b.y;
    b.x += b.vx * dt; b.y += b.vy * dt; b.age += dt;
    if (this.tick % 3 === 0) {
      b.trail.push([b.x, b.y]); if (b.trail.length > 84) b.trail.shift();
    }
    for (const target of this.targets) {
      if (target.activated) continue;
      const d = distanceToSegment(target.x, target.y, ax, ay, b.x, b.y);
      if (d <= target.radius + 0.22) {
        if (b.energy >= target.required) {
          target.activated = true; target.activationTick = this.tick; target.activationX = target.x; target.activationY = target.y;
          const precision = clamp(1 - d / (target.radius + 0.22), 0, 1);
          this.activations.push({ tick: this.tick, targetId: target.id, branchId: b.id, energy: b.energy, precision });
          this.score += 100 + Math.round(precision * 100) + Math.round(b.energy * 0.8);
          this.precision += precision; this.chain++; this.bestChain = Math.max(this.bestChain, this.chain);
          const cost = Math.min(target.required, b.energy); b.energy -= cost; this.spentEnergy += cost; this.productiveEnergy += cost;
          this.onEffect?.(target.x, target.y, 1.25);
          if (b.energy < 8) { this.spentEnergy += b.energy; b.energy = 0; b.alive = false; }
        } else {
          this.chain = 0;
          b.energy = Math.max(0, b.energy - 2.5); this.spentEnergy += 2.5;
          if (b.energy <= 0) b.alive = false;
        }
        break;
      }
    }
    if (b.alive && (b.age >= 9 || Math.abs(b.x) > ARENA.width / 2 + 2 || Math.abs(b.y) > ARENA.height / 2 + 2 || b.energy <= 0)) {
      this.spentEnergy += b.energy;
      b.energy = 0;
      b.alive = false;
      this.chain = 0;
    }
  }

  loadReplay(events: PerformanceEvent[], settings: Partial<ReplaySettings> = {}, mode: Mode = this.mode): void {
    if (settings.slowPractice !== undefined) this.slowPractice = settings.slowPractice;
    if (settings.aimAssist !== undefined) this.aimAssist = settings.aimAssist;
    if (settings.reducedMotion !== undefined) this.reducedMotion = settings.reducedMotion;
    this.reset(mode);
    this.replaying = true;
    this.events.push(...events.map(e => ({ ...e })));
    this.replayQueue = events.map(e => ({ ...e })).sort((a, b) => a.tick - b.tick);
  }

  exportEvents(): { format: string; seed: number; mode: Mode; fixedStep: number; settings: ReplaySettings; events: PerformanceEvent[]; activations: Activation[]; score: number } {
    return { format: 'aethervfx-performance-v1', seed: this.seed, mode: this.mode, fixedStep: FIXED_DT, settings: { ...this.initialSettings }, events: this.events.map(e => ({ ...e })), activations: this.activations.map(a => ({ ...a })), score: this.score };
  }

  static percentile(values: number[], fraction: number): number {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))];
  }
}
