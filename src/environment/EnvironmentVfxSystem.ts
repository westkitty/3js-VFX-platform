/** Deterministic, lifecycle-owned environmental VFX for the existing workbench. */
import * as THREE from 'three';
import { SeededRandom } from '../core/SeededRandom';

export type EnvironmentScenarioId = 'storm_rain' | 'ash_drift' | 'void_motes';

const PROFILES = {
  storm_rain: { count: 900, color: 0x72b9ff, size: 0.045, speed: 18, span: 34 },
  ash_drift: { count: 520, color: 0xff9966, size: 0.075, speed: 1.4, span: 30 },
  void_motes: { count: 420, color: 0xa855f7, size: 0.095, speed: 0.75, span: 26 },
} as const;

interface Runtime {
  id: EnvironmentScenarioId;
  points: THREE.Points;
  positions: Float32Array;
  velocities: Float32Array;
  phase: Float32Array;
  profile: (typeof PROFILES)[EnvironmentScenarioId];
}

export interface EnvironmentState {
  active: EnvironmentScenarioId[];
  particles: number;
  charge: number;
}

export class EnvironmentVfxSystem {
  private readonly active = new Map<EnvironmentScenarioId, Runtime>();
  private charge = 0;
  constructor(private readonly scene: THREE.Scene) {}

  public enable(id: EnvironmentScenarioId, seed = 0xAE7E): void {
    if (this.active.has(id)) return;
    const profile = PROFILES[id];
    const rng = new SeededRandom(seed ^ this.hash(id));
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(profile.count * 3);
    const velocities = new Float32Array(profile.count * 3);
    const phase = new Float32Array(profile.count);
    for (let i = 0; i < profile.count; i++) {
      const j = i * 3;
      positions[j] = rng.range(-profile.span, profile.span);
      positions[j + 1] = rng.range(0.5, 18);
      positions[j + 2] = rng.range(-profile.span, profile.span);
      phase[i] = rng.range(0, Math.PI * 2);
      if (id === 'storm_rain') {
        velocities[j] = rng.signed(0.5);
        velocities[j + 1] = -profile.speed * rng.range(0.8, 1.15);
        velocities[j + 2] = rng.signed(0.4);
      } else {
        velocities[j] = rng.signed(profile.speed);
        velocities[j + 1] = rng.range(0.05, profile.speed * 0.45);
        velocities[j + 2] = rng.signed(profile.speed);
      }
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: profile.color, size: profile.size, transparent: true,
      opacity: id === 'void_motes' ? 0.72 : 0.62, depthWrite: false, sizeAttenuation: true,
    });
    const points = new THREE.Points(geometry, material);
    points.name = `Environment:${id}`;
    this.scene.add(points);
    this.active.set(id, { id, points, positions, velocities, phase, profile });
  }

  public disable(id: EnvironmentScenarioId): void {
    const runtime = this.active.get(id);
    if (!runtime) return;
    this.scene.remove(runtime.points);
    runtime.points.geometry.dispose();
    (runtime.points.material as THREE.Material).dispose();
    this.active.delete(id);
  }

  public toggle(id: EnvironmentScenarioId, enabled: boolean, seed?: number): void {
    if (enabled) this.enable(id, seed); else this.disable(id);
  }

  public reactToMutation(type: string, intensity = 1): void {
    if (type === 'storm_charge' || type === 'lava' || type === 'arcane_fracture') {
      this.charge = Math.min(1, this.charge + 0.12 * Math.max(0, intensity));
      if (!this.active.has('storm_rain')) this.enable('storm_rain', 0x5107);
    }
    if (type === 'void_scar' && !this.active.has('void_motes')) this.enable('void_motes', 0xB01D);
    if (type === 'scorch' && !this.active.has('ash_drift')) this.enable('ash_drift', 0xA511);
  }

  public update(dt: number, time: number): void {
    const safeDt = Math.max(0, dt);
    this.charge = Math.max(0, this.charge - safeDt * 0.035);
    for (const runtime of this.active.values()) {
      const { id, positions, velocities, phase, profile } = runtime;
      for (let i = 0; i < profile.count; i++) {
        const j = i * 3;
        if (id === 'storm_rain') {
          positions[j] += (velocities[j] + Math.sin(time * 0.7 + phase[i]) * this.charge * 1.8) * safeDt;
          positions[j + 1] += velocities[j + 1] * safeDt;
          positions[j + 2] += velocities[j + 2] * safeDt;
          if (positions[j + 1] < 0) positions[j + 1] = 18;
        } else {
          const swirl = Math.sin(time * (id === 'ash_drift' ? 0.55 : 0.35) + phase[i]);
          positions[j] += (velocities[j] + swirl * profile.speed) * safeDt;
          positions[j + 1] += velocities[j + 1] * safeDt;
          positions[j + 2] += (velocities[j + 2] + Math.cos(time * 0.45 + phase[i]) * profile.speed) * safeDt;
          if (positions[j + 1] > 18) positions[j + 1] = 0.5;
        }
        const s = profile.span;
        if (positions[j] > s) positions[j] = -s;
        if (positions[j] < -s) positions[j] = s;
        if (positions[j + 2] > s) positions[j + 2] = -s;
        if (positions[j + 2] < -s) positions[j + 2] = s;
      }
      (runtime.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  public getState(): EnvironmentState {
    return {
      active: Array.from(this.active.keys()),
      particles: Array.from(this.active.values()).reduce((sum, item) => sum + item.profile.count, 0),
      charge: this.charge,
    };
  }

  public clear(): void { for (const id of Array.from(this.active.keys())) this.disable(id); this.charge = 0; }
  public destroy(): void { this.clear(); }

  private hash(value: string): number {
    let h = 2166136261;
    for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
    return h >>> 0;
  }
}
