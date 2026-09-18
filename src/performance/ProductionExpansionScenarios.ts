import * as THREE from 'three';
import type { AbilityDefinition } from '../types';
import { globalAbilityRegistry } from '../abilities/AbilityRegistry';
import { validateAbilityDefinition } from '../schema/AbilityValidator';
import type { SequenceDefinition } from '../sequence/SequenceModel';
import type { PerformanceContext, PerformanceScenario } from './PerformanceScenario';
import type { ScenarioConfig } from './PerformanceTypes';

const BASE_ID = 'perf_authored_storm_lance';

function authoredStormAbility(): AbilityDefinition {
  return {
    id: BASE_ID,
    name: 'Authored Storm Lance',
    school: 'stormcraft',
    description: 'Schema-authored stress ability that telegraphs, travels, impacts, mutates terrain, and charges the environment.',
    iconName: 'Zap',
    targeting: { shape: 'zone', range: 28, radius: 5, surfacePolicy: 'project' },
    timing: { windup: 0.1, travelSpeed: 24, hold: 0.35, fade: 0.25, cooldown: 0.5 },
    modules: [
      { type: 'telegraph', params: { shape: 'zone', range: 18, radius: 5, warningDuration: 0.3, commitDuration: 0.15 } },
      { type: 'particles', params: { count: 180, speed: 8, size: 0.8, color: '#88bbff' } },
      { type: 'beam', params: { radius: 0.4, intensity: 2, scrollSpeed: 4, colorCore: '#ffffff', colorGlow: '#5599ff' } },
      { type: 'decal', params: { decalType: 'storm_charge', radius: 5, duration: 24 } },
    ],
    feedback: { cameraShake: 0.12, flashIntensity: 0.18, lightColor: '#88bbff', lightRadius: 16 },
    budget: { maxParticles: 260, dynamicLights: 1 },
  };
}

function registerAuthored(): AbilityDefinition {
  const definition = authoredStormAbility();
  const checked = validateAbilityDefinition(definition);
  if (!checked.ok || !checked.definition) throw new Error('authored performance ability failed schema validation');
  const result = globalAbilityRegistry.register(checked.definition, { duplicates: 'replace' });
  if (!result.ok) throw new Error('authored performance ability registration failed');
  return checked.definition;
}

export class AuthoringPreviewChurnScenario implements PerformanceScenario {
  readonly config: ScenarioConfig = {
    id: 'authoring_preview_churn', name: 'Authoring Preview Churn',
    description: 'Validates and hot-applies schema-backed authored definitions under deterministic preview churn.',
    warmupFrames: 30, measuredFrames: 360, seed: 0xA071001,
    smokeOverride: { warmupFrames: 10, measuredFrames: 80 },
  };
  private base = authoredStormAbility();
  setup(ctx: PerformanceContext): void {
    ctx.abilityMgr.clearAll();
    const target = new THREE.Vector3(0, 0, 8);
    const origin = new THREE.Vector3(0, 1, 0);
    const hit = ctx.engine.surfaceQuery.projectPoint(target);
    ctx.abilityMgr.castPreview({
      abilityId: this.base.id, origin, target: hit?.point ?? target,
      direction: target.clone().sub(origin).normalize(), distance: 8, surface: hit, seed: this.config.seed,
    }, this.base);
  }
  update(ctx: PerformanceContext, frame: number): void {
    if (frame % 3 !== 0) return;
    const next = structuredClone(this.base);
    next.timing.windup = 0.08 + (frame % 11) * 0.005;
    const particles = next.modules.find((m) => m.type === 'particles');
    if (particles) particles.params.count = 120 + (frame % 8) * 15;
    const checked = validateAbilityDefinition(next);
    if (!checked.ok || !checked.definition) throw new Error('authoring churn generated invalid schema data');
    ctx.abilityMgr.updatePreviewDefinition(checked.definition);
  }
  cleanup(ctx: PerformanceContext): void { ctx.abilityMgr.clearAll(); }
}

export class SemanticParallelLargeScenario implements PerformanceScenario {
  readonly config: ScenarioConfig = {
    id: 'semantic_parallel_large', name: 'Large Semantic Parallel Sequence',
    description: 'Executes real nested sequence/parallel/wait/emit/travel/field/impact/residue nodes with deterministic trace.',
    warmupFrames: 20, measuredFrames: 300, seed: 0x5E91002,
    smokeOverride: { warmupFrames: 5, measuredFrames: 80 },
  };
  setup(ctx: PerformanceContext): void {
    const ability = registerAuthored();
    const branches = Array.from({ length: 6 }, (_, i) => ({
      id: 'branch_' + i, type: 'sequence' as const, children: [
        { id: 'wait_' + i, type: 'wait' as const, duration: i * 0.01 },
        { id: 'emit_' + i, type: 'emit' as const, abilityId: ability.id, duration: 0 },
        { id: 'travel_' + i, type: 'travel' as const, duration: 0.08 + i * 0.01 },
        { id: 'field_' + i, type: 'field' as const, duration: 0.05 },
        { id: 'impact_' + i, type: 'impact' as const, duration: 0.03 },
        { id: 'residue_' + i, type: 'residue' as const, duration: 0.02 },
      ],
    }));
    const definition: SequenceDefinition = {
      schemaVersion: '1.0.0', id: 'perf_parallel_semantic', name: 'Performance Parallel Semantic',
      description: 'Representative nested semantic sequence.', seed: this.config.seed,
      root: { id: 'root', type: 'parallel', join: 'all', children: branches },
    };
    ctx.sequenceRuntime.load(definition);
    ctx.sequenceRuntime.start();
  }
  update(): void {}
  cleanup(ctx: PerformanceContext): void {
    ctx.sequenceRuntime.stop(); ctx.abilityMgr.clearAll(); ctx.terrain.resetTerrain();
    globalAbilityRegistry.remove(BASE_ID);
  }
}

export class EnvironmentMixScenario implements PerformanceScenario {
  readonly config: ScenarioConfig = {
    id: 'environment_mix', name: 'Environmental VFX Mix',
    description: 'Runs storm rain, drifting ash, and void motes together under bounded deterministic particle budgets.',
    warmupFrames: 30, measuredFrames: 420, seed: 0xE110003,
    smokeOverride: { warmupFrames: 10, measuredFrames: 80 },
  };
  setup(ctx: PerformanceContext): void {
    ctx.environment.clear();
    ctx.environment.enable('storm_rain', this.config.seed);
    ctx.environment.enable('ash_drift', this.config.seed + 1);
    ctx.environment.enable('void_motes', this.config.seed + 2);
  }
  update(): void {}
  cleanup(ctx: PerformanceContext): void { ctx.environment.clear(); }
}

export class LayeredMutationFieldScenario implements PerformanceScenario {
  readonly config: ScenarioConfig = {
    id: 'layered_mutation_field', name: 'Layered Mutation Field',
    description: 'Exercises deterministic conflict resolution, budgets, residue visuals, and layered persistent state.',
    warmupFrames: 20, measuredFrames: 320, seed: 0x1A9E004,
    smokeOverride: { warmupFrames: 5, measuredFrames: 70 },
  };
  setup(ctx: PerformanceContext): void {
    ctx.terrain.resetTerrain();
    const types = ['arcane_fracture', 'fungal_bloom', 'storm_charge', 'crystal', 'void_scar'] as const;
    for (let i = 0; i < 48; i++) {
      const angle = i * 0.72;
      const r = 2 + (i % 8) * 1.2;
      ctx.terrain.mutationManager.applyMutation({
        type: types[i % types.length],
        center: [Math.cos(angle) * r, 0, Math.sin(angle) * r],
        radius: 3.5, intensity: 0.8 + (i % 3) * 0.1,
        duration: 9999, seed: this.config.seed + i,
      });
    }
  }
  update(): void {}
  cleanup(ctx: PerformanceContext): void { ctx.terrain.resetTerrain(); }
  getActiveMutationCount(ctx: PerformanceContext): number { return ctx.terrain.mutationManager.getActiveCount(); }
  getVisualDecalCount(ctx: PerformanceContext): number { return ctx.terrain.getDecalCount(); }
}

export class EnvironmentToggleChurnScenario implements PerformanceScenario {
  readonly config: ScenarioConfig = {
    id: 'environment_toggle_churn', name: 'Environment Lifecycle Churn',
    description: 'Repeatedly enables/disables owned environmental resources to prove clean disposal.',
    warmupFrames: 20, measuredFrames: 360, seed: 0x71C1005,
    smokeOverride: { warmupFrames: 5, measuredFrames: 80 },
  };
  setup(ctx: PerformanceContext): void { ctx.environment.clear(); }
  update(ctx: PerformanceContext, frame: number): void {
    if (frame % 12 !== 0) return;
    const cycle = Math.floor(frame / 12) % 3;
    const ids = ['storm_rain', 'ash_drift', 'void_motes'] as const;
    for (let i = 0; i < ids.length; i++) ctx.environment.toggle(ids[i], i === cycle, this.config.seed + frame + i);
  }
  cleanup(ctx: PerformanceContext): void { ctx.environment.clear(); }
}

export class AuthoredAftermathE2EScenario implements PerformanceScenario {
  readonly config: ScenarioConfig = {
    id: 'authored_aftermath_e2e', name: 'Authored Ability to Aftermath E2E',
    description: 'Runs schema-authored ability through semantic sequence, travel/impact, persistent storm-charge mutation, and environmental response.',
    warmupFrames: 20, measuredFrames: 360, seed: 0xE2E1006,
    smokeOverride: { warmupFrames: 5, measuredFrames: 90 },
  };
  setup(ctx: PerformanceContext): void {
    ctx.terrain.resetTerrain(); ctx.environment.clear(); ctx.abilityMgr.clearAll();
    const ability = registerAuthored();
    const definition: SequenceDefinition = {
      schemaVersion: '1.0.0', id: 'perf_authored_e2e', name: 'Authored End to End',
      description: 'Real authored runtime integration path.', seed: this.config.seed,
      root: { id: 'e2e_root', type: 'sequence', children: [
        { id: 'e2e_emit', type: 'emit', abilityId: ability.id, duration: 0 },
        { id: 'e2e_travel', type: 'travel', duration: 0.35 },
        { id: 'e2e_field', type: 'field', duration: 0.12 },
        { id: 'e2e_impact', type: 'impact', duration: 0.08 },
        { id: 'e2e_residue', type: 'residue', duration: 0.05 },
      ] },
    };
    ctx.sequenceRuntime.load(definition); ctx.sequenceRuntime.start();
  }
  update(ctx: PerformanceContext, frame: number): void {
    if (frame === 180 && ctx.sequenceRuntime.getState().status === 'complete') {
      ctx.sequenceRuntime.restart();
    }
  }
  cleanup(ctx: PerformanceContext): void {
    ctx.sequenceRuntime.stop(); ctx.abilityMgr.clearAll(); ctx.terrain.resetTerrain(); ctx.environment.clear();
    globalAbilityRegistry.remove(BASE_ID);
  }
  getActiveMutationCount(ctx: PerformanceContext): number { return ctx.terrain.mutationManager.getActiveCount(); }
  getVisualDecalCount(ctx: PerformanceContext): number { return ctx.terrain.getDecalCount(); }
}
