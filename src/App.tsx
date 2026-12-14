/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Engine } from './core/Engine';
import { TerrainManager } from './terrain/TerrainManager';
import { AbilityManager, type AbilityPreviewState } from './abilities/AbilityRuntime';
import { FreehandCaster } from './drawing/FreehandCaster';
import { SurfaceIndicatorManager, type SurfaceIndicatorConfig } from './indicators/SurfaceIndicatorManager';
import { SurfaceValidationFixture } from './validation/SurfaceValidationFixture';
import { runSurfaceRuntimeValidation, type SurfaceRuntimeValidationReport } from './validation/SurfaceRuntimeValidator';
import { globalAbilityRegistry } from './abilities/AbilityRegistry';
import { AbilitySequenceEmitter } from './sequence/AbilitySequenceEmitter';
import { SequenceRuntime, type SequenceRuntimeState } from './sequence/SequenceRuntime';
import { loadSequenceLibrary, upsertSequence } from './sequence/SequenceLibrary';
import type { SequenceDefinition } from './sequence/SequenceModel';
import { EnvironmentVfxSystem, type EnvironmentState, type EnvironmentScenarioId } from './environment/EnvironmentVfxSystem';
import { SurfaceHit, AbilityDefinition, WorkbenchMode, SurfaceMutationType } from './types';

import { TopNavbar } from './components/TopNavbar';
import { SceneViewport } from './components/SceneViewport';
import { VfxLabPanel } from './components/VfxLabPanel';
import { PresetBuilderPanel } from './components/PresetBuilderPanel';
import { SequenceLabPanel } from './components/SequenceLabPanel';
import { SurfaceLabPanel } from './components/SurfaceLabPanel';
import { IndicatorLabPanel } from './components/IndicatorLabPanel';
import { FreehandPanel } from './components/FreehandPanel';
import { PerformancePanel } from './components/PerformancePanel';
import { PresetsModal } from './components/PresetsModal';

import * as THREE from 'three';

type SurfaceValidationWindow = Window & {
  __AETHERVFX_SURFACE_VALIDATION__?: SurfaceRuntimeValidationReport;
};

const IDLE_SEQUENCE_STATE: SequenceRuntimeState = {
  status: 'idle', elapsed: 0, duration: 0,
  activeNodeIds: [], completedNodeIds: [], nodeProgress: {},
  emitCount: 0, lastEmit: null, waitingNodeIds: [], failure: null, trace: [],
};

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);

  const engineRef = useRef<Engine | null>(null);
  const terrainRef = useRef<TerrainManager | null>(null);
  const abilityMgrRef = useRef<AbilityManager | null>(null);
  const freehandCasterRef = useRef<FreehandCaster | null>(null);
  const indicatorMgrRef = useRef<SurfaceIndicatorManager | null>(null);
  const sequenceRuntimeRef = useRef<SequenceRuntime | null>(null);
  const sequenceEmitterRef = useRef<AbilitySequenceEmitter | null>(null);
  const environmentRef = useRef<EnvironmentVfxSystem | null>(null);

  const [currentMode, setCurrentMode] = useState<WorkbenchMode>('vfx_lab');
  const [selectedAbility, setSelectedAbility] = useState<AbilityDefinition>(globalAbilityRegistry.getAll()[0]);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [isSpellbookOpen, setIsSpellbookOpen] = useState<boolean>(false);
  const [activeSpellsCount, setActiveSpellsCount] = useState<number>(0);
  const [previewState, setPreviewState] = useState<AbilityPreviewState>({ hasPreview: false, time: 0, duration: 0, phase: 'done' });
  const [surfaceValidationReport, setSurfaceValidationReport] = useState<SurfaceRuntimeValidationReport | null>(null);

  const [terraformTool, setTerraformTool] = useState<'sculpt' | 'mutate'>('mutate');
  const [sculptMode, setSculptMode] = useState<'elevate' | 'depress'>('elevate');
  const [mutationType, setMutationType] = useState<SurfaceMutationType>('scorch');
  const [brushRadius, setBrushRadius] = useState<number>(6);
  const [indicatorConfig, setIndicatorConfig] = useState<SurfaceIndicatorConfig>({
    shape: 'line',
    direction: new THREE.Vector3(0, 0, 1),
    range: 10,
    radius: 5,
    angle: Math.PI / 3,
    width: 2,
    warningDuration: 0.8,
    commitDuration: 0.35,
  });
  const [activeIndicatorCount, setActiveIndicatorCount] = useState(0);

  const sequenceLibrary = useMemo(() => loadSequenceLibrary(), []);
  const [sequenceDefinitions, setSequenceDefinitions] = useState<SequenceDefinition[]>(sequenceLibrary.definitions);
  const [selectedSequenceId, setSelectedSequenceId] = useState<string | null>(sequenceLibrary.definitions[0]?.id ?? null);
  const [sequenceState, setSequenceState] = useState<SequenceRuntimeState>(IDLE_SEQUENCE_STATE);
  const [sequenceOwnedCount, setSequenceOwnedCount] = useState(0);
  const [environmentState, setEnvironmentState] = useState<EnvironmentState>({ active: [], particles: 0, charge: 0 });

  useEffect(() => {
    if (!containerRef.current) return;

    const engine = new Engine(containerRef.current);
    engineRef.current = engine;

    const terrain = new TerrainManager(engine.scene);
    terrainRef.current = terrain;
    const environment = new EnvironmentVfxSystem(engine.scene);
    environmentRef.current = environment;
    const unsubscribeEnvironment = terrain.mutationManager.subscribe('onMutationAdded', (mutation) => {
      environment.reactToMutation(mutation.type, mutation.intensity);
    });

    const search = new URLSearchParams(window.location.search);
    const surfaceAutoTestEnabled = search.get('surfaceAutoTest') === '1';
    const fixtureEnabled = search.get('surfaceFixture') === '1' || surfaceAutoTestEnabled;
    const validationFixture = fixtureEnabled ? new SurfaceValidationFixture(engine.scene) : null;
    engine.surfaceQuery.setPlayableMeshes([
      terrain.getMesh(),
      ...(validationFixture?.getPlayableMeshes() ?? []),
    ]);

    const abilityMgr = new AbilityManager(engine.scene, terrain, engine.postFX);
    abilityMgrRef.current = abilityMgr;

    const freehandCaster = new FreehandCaster(engine.scene, engine.surfaceQuery);
    freehandCasterRef.current = freehandCaster;

    const indicatorMgr = new SurfaceIndicatorManager(engine.scene, engine.surfaceQuery);
    indicatorMgrRef.current = indicatorMgr;

    // Sequence emits are placed deterministically: the stage's derived seed
    // chooses the bearing, so the same sequence always lands the same way.
    const sequenceEmitter = new AbilitySequenceEmitter(abilityMgr, globalAbilityRegistry, (event) => {
      const origin = new THREE.Vector3(0, 1, 0);
      const bearing = ((event.seed % 3600) / 3600) * Math.PI * 2;
      const flat = new THREE.Vector3(Math.cos(bearing) * 8, 0, Math.sin(bearing) * 8);
      const hit = engine.surfaceQuery.projectPoint(flat);
      return { origin, target: hit ? hit.point.clone() : flat, surface: hit };
    });
    sequenceEmitterRef.current = sequenceEmitter;

    const sequenceRuntime = new SequenceRuntime(sequenceEmitter);
    sequenceRuntimeRef.current = sequenceRuntime;

    const isTestMode = import.meta.env.DEV && (search.get('testMode') === '1' || search.get('surfaceAutoTest') === '1' || search.get('perfTest') === '1');

    if (isTestMode) {
      let activeRequestedMode = 'vfx_lab';
      const normalizeMode = (mode: string): WorkbenchMode => {
        if (mode === 'indicator' || mode === 'telegraphs') return 'telegraphs';
        if (mode === 'cast' || mode === 'vfx_lab') return 'vfx_lab';
        if (mode === 'sequence' || mode === 'macro_lab') return 'macro_lab';
        if (mode === 'terrain' || mode === 'terraformer') return 'terraformer';
        if (mode === 'freehand' || mode === 'freehand_drawing') return 'freehand_drawing';
        if (mode === 'perf_lab') return 'perf_lab';
        return 'vfx_lab';
      };

      const normalizeMutationType = (type: string): SurfaceMutationType => {
        if (type === 'crater' || type === 'scorch' || type === 'burn') return 'scorch';
        if (type === 'raise' || type === 'crystal') return 'crystal';
        if (type === 'frost') return 'frost';
        if (type === 'lava') return 'lava';
        if (type === 'void_scar') return 'void_scar';
        if (type === 'golden_rune') return 'golden_rune';
        return 'scorch';
      };

      const testApi = {
        engine,
        terrain,
        abilityMgr,
        freehandCaster,
        indicatorMgr,
        sequenceRuntime,
        sequenceEmitter,
        environment,
        sequenceDefinitions: sequenceLibrary.definitions,
        globalAbilityRegistry,
        postFX: engine.postFX,
        getRegisteredAbilityIds: () => globalAbilityRegistry.getAll().map((a) => a.id),
        isEngineReady: () => !!engine && !!engine.renderer,
        setMode: (mode: string) => {
          activeRequestedMode = mode;
          setCurrentMode(normalizeMode(mode));
        },
        getMode: () => activeRequestedMode,
        getActiveAbilityCount: () => abilityMgr.getActiveCount(),
        castAbility: (id: string, origin = { x: 0, y: 0, z: 0 }, target = { x: 10, y: 0, z: 10 }) => {
          const def = globalAbilityRegistry.get(id) ?? globalAbilityRegistry.getAll()[0];
          if (!def) return { success: false };
          const origVec = new THREE.Vector3(origin.x, origin.y, origin.z);
          const targVec = new THREE.Vector3(target.x, target.y, target.z);
          const dirVec = targVec.clone().sub(origVec);
          const dist = dirVec.length() || 1;
          dirVec.normalize();
          const request = {
            id: `cast_${Date.now()}`,
            abilityId: def.id,
            origin: origVec,
            target: targVec,
            direction: dirVec,
            distance: dist,
            surface: engine.surfaceQuery.projectPoint(targVec) ?? undefined,
            seed: 12345,
            timestamp: engine.clock.simulationTime,
          };
          const instance = abilityMgr.cast(request, def);
          return { success: !!instance, instanceId: instance ? instance.id : undefined };
        },
        getMutationCount: () => terrain.mutationManager.getActiveCount(),
        applyTerrainMutation: (type: any, center = { x: 0, y: 0, z: 0 }, radius = 4, depth = 1.5) => {
          const centerArray: [number, number, number] = Array.isArray(center)
            ? [center[0], center[1], center[2]]
            : [center.x ?? 0, center.y ?? 0, center.z ?? 0];
          const mut = terrain.mutationManager.applyMutation({
            type: normalizeMutationType(type),
            center: centerArray,
            radius,
            intensity: depth,
          });
          return { success: !!mut, mutationId: mut ? mut.id : undefined };
        },
        undoTerrainMutation: () => {
          const success = terrain.mutationManager.undo();
          return { success, count: terrain.mutationManager.getActiveCount() };
        },
        redoTerrainMutation: () => {
          const success = terrain.mutationManager.redo();
          return { success, count: terrain.mutationManager.getActiveCount() };
        },
        exportTerrainMutations: () => terrain.mutationManager.exportDocument(),
        importTerrainMutations: (data: any) => {
          const jsonStr = typeof data === 'string' ? data : JSON.stringify(data);
          const res = terrain.mutationManager.importJson(jsonStr);
          return { success: res.ok, count: terrain.mutationManager.getActiveCount() };
        },
        clearTerrainMutations: () => terrain.mutationManager.reset(),
        toggleEnvironment: (id: EnvironmentScenarioId, enabled: boolean) => environment.toggle(id, enabled, 0xA37E),
        getEnvironmentState: () => environment.getState(),
        playSequence: (sequenceId?: string) => {
          const targetSeq = sequenceId
            ? sequenceLibrary.definitions.find((s) => s.id === sequenceId) ?? sequenceLibrary.definitions[0]
            : sequenceLibrary.definitions[0];
          if (!targetSeq) return { success: false };
          sequenceRuntime.load(targetSeq);
          sequenceRuntime.start();
          return { success: true };
        },
        THREE,
      };
      (window as any).__AETHERVFX_TEST_API__ = testApi;
      (window as any).__RUNTIME__ = testApi;
      (window as any).THREE = THREE;
    }

    let previewUiElapsed = 0;
    engine.registerUpdateCallback((dt, time) => {
      terrain.update(time);
      abilityMgr.update(dt, time);
      freehandCaster.update(time);
      indicatorMgr.update(dt);
      environment.update(dt, time);

      // EngineClock owns simulation time: pausing the clock stops delivering
      // deltas here, which is exactly what pauses the sequence.
      sequenceRuntime.advance(dt);

      engine.updateMetricCounters(
        abilityMgr.getTotalParticleCount(),
        terrain.getDecalCount(),
        abilityMgr.getActiveCount()
      );

      previewUiElapsed += dt;
      if (previewUiElapsed >= 0.05) {
        previewUiElapsed = 0;
        setActiveSpellsCount(abilityMgr.getActiveCount());
        setPreviewState(abilityMgr.getPreviewState());
        setActiveIndicatorCount(indicatorMgr.getActiveCount());
        setSequenceState(sequenceRuntime.getState());
        setSequenceOwnedCount(sequenceEmitter.getOwnedCount());
        setEnvironmentState(environment.getState());
      }
    });

    engine.start();

    // Opt-in runtime validation. It runs after the engine's first scheduled render
    // so renderer.info starts from the normal scene, and it never runs on the
    // default user route.
    const validationFrameId = surfaceAutoTestEnabled && validationFixture
      ? requestAnimationFrame(() => {
          const report = runSurfaceRuntimeValidation(engine, validationFixture, indicatorMgr, freehandCaster);
          setSurfaceValidationReport(report);
          (window as SurfaceValidationWindow).__AETHERVFX_SURFACE_VALIDATION__ = report;
          if (report.passed) console.info('[AetherVFX surface validation] PASS', report);
          else console.error('[AetherVFX surface validation] FAIL', report);
        })
      : null;

    const initialSequence = sequenceLibrary.definitions[0];
    if (initialSequence) {
      sequenceRuntime.load(initialSequence);
      setSequenceState(sequenceRuntime.getState());
    }

    return () => {
      if (validationFrameId !== null) cancelAnimationFrame(validationFrameId);
      if (surfaceAutoTestEnabled) delete (window as SurfaceValidationWindow).__AETHERVFX_SURFACE_VALIDATION__;
      if (isTestMode) {
        delete (window as any).__AETHERVFX_TEST_API__;
        delete (window as any).__RUNTIME__;
      }
      sequenceRuntime.stop();
      unsubscribeEnvironment();
      environment.destroy();
      abilityMgr.clearAll();
      freehandCaster.clear();
      indicatorMgr.clear();
      validationFixture?.destroy();
      terrain.destroy();
      engine.destroy();
    };
  }, []);

  const handleSelectAbility = (ability: AbilityDefinition) => {
    setSelectedAbility(ability);
    const manager = abilityMgrRef.current;
    if (manager?.getPreviewState().hasPreview) {
      manager.updatePreviewDefinition(ability);
      setPreviewState(manager.getPreviewState());
    }
  };

  const handleCastPreview = (hit: SurfaceHit) => {
    const manager = abilityMgrRef.current;
    if (!manager) return;

    const origin = new THREE.Vector3(0, 1, 0);
    const target = hit.point.clone();
    const direction = target.clone().sub(origin).normalize();

    manager.castPreview(
      {
        abilityId: selectedAbility.id,
        origin,
        target,
        direction,
        distance: origin.distanceTo(target),
        surface: hit,
        seed: 0xA37E,
      },
      selectedAbility
    );
    setPreviewState(manager.getPreviewState());
  };

  const handleSeekPreview = (seconds: number) => {
    const manager = abilityMgrRef.current;
    if (!manager) return;
    setPreviewState(manager.seekPreview(seconds));
  };

  const handleRestartPreview = () => {
    const manager = abilityMgrRef.current;
    if (!manager) return;
    setPreviewState(manager.restartPreview());
  };

  const handleCastSpell = (hit: SurfaceHit) => {
    if (currentMode === 'telegraphs') {
      const origin = new THREE.Vector3(0, 1, 0);
      const direction = hit.point.clone().sub(origin);
      if (direction.lengthSq() < 1e-8) direction.set(0, 0, 1);
      indicatorMgrRef.current?.show(hit, {
        ...indicatorConfig,
        direction: direction.normalize(),
      });
      return;
    }

    if (currentMode === 'terraformer') {
      if (!terrainRef.current) return;
      if (terraformTool === 'sculpt') {
        const str = sculptMode === 'elevate' ? 0.8 : -0.8;
        terrainRef.current.sculptTerrain(hit.point, brushRadius, str);
      } else {
        const simTime = engineRef.current?.clock.getSimulationTime() ?? 0;
        terrainRef.current.applyMutation(mutationType, hit.point, brushRadius, 1.0, simTime, 10.0, undefined, hit.surfaceId, hit.normal);
      }
      return;
    }

    if (!abilityMgrRef.current) return;

    const origin = new THREE.Vector3(0, 1, 0);
    const target = hit.point.clone();
    const dir = target.clone().sub(origin).normalize();
    const dist = origin.distanceTo(target);

    abilityMgrRef.current.cast(
      {
        abilityId: selectedAbility.id,
        origin,
        target,
        direction: dir,
        distance: dist,
        surface: hit,
        seed: engineRef.current?.rng.next() ?? 0xa37e,
      },
      selectedAbility
    );
  };

  const handleDrawPoint = (hit: SurfaceHit) => {
    if (!freehandCasterRef.current) return;
    if (!freehandCasterRef.current.getIsDrawing()) freehandCasterRef.current.startDrawing(hit);
    else freehandCasterRef.current.addPoint(hit);
  };

  const handleDrawFinish = () => {
    if (!freehandCasterRef.current || !abilityMgrRef.current) return;
    const path = freehandCasterRef.current.finishDrawing();
    if (path && path.length >= 2) {
      const origin = path[0];
      const target = path[path.length - 1];

      abilityMgrRef.current.cast(
        {
          abilityId: selectedAbility.id,
          origin,
          target,
          direction: target.clone().sub(origin).normalize(),
          distance: origin.distanceTo(target),
          surface: null,
          path,
          seed: Math.random(),
        },
        selectedAbility
      );
    }
  };

  const syncSequenceUi = () => {
    const runtime = sequenceRuntimeRef.current;
    if (runtime) setSequenceState(runtime.getState());
    setSequenceOwnedCount(sequenceEmitterRef.current?.getOwnedCount() ?? 0);
  };

  const handleSelectSequence = (id: string) => {
    setSelectedSequenceId(id);
    const runtime = sequenceRuntimeRef.current;
    const definition = sequenceDefinitions.find((candidate) => candidate.id === id);
    if (!runtime || !definition) return;
    runtime.stop();
    runtime.load(definition);
    syncSequenceUi();
  };

  const handleRunSequence = () => {
    const runtime = sequenceRuntimeRef.current;
    const definition = sequenceDefinitions.find((candidate) => candidate.id === selectedSequenceId);
    if (!runtime || !definition) return;

    // Running is a simulation action; resume the clock so the stages advance.
    if (engineRef.current) engineRef.current.isPaused = false;
    runtime.load(definition);
    runtime.start();
    syncSequenceUi();
  };

  const handleRestartSequence = () => {
    sequenceRuntimeRef.current?.restart();
    syncSequenceUi();
  };

  const handleStopSequence = () => {
    sequenceRuntimeRef.current?.stop();
    syncSequenceUi();
  };

  const handlePauseSequence = () => {
    sequenceRuntimeRef.current?.pause();
    syncSequenceUi();
  };

  const handleResumeSequence = () => {
    sequenceRuntimeRef.current?.resume();
    syncSequenceUi();
  };

  const handleStepSequence = () => {
    sequenceRuntimeRef.current?.step(1 / 60);
    syncSequenceUi();
  };

  const handleImportSequence = (definition: SequenceDefinition) => {
    setSequenceDefinitions((previous) => upsertSequence(previous, definition));
    setSelectedSequenceId(definition.id);
    const runtime = sequenceRuntimeRef.current;
    if (!runtime) return;
    runtime.stop();
    runtime.load(definition);
    syncSequenceUi();
  };

  const handleToggleGrid = () => {
    const next = !showGrid;
    setShowGrid(next);
    terrainRef.current?.setShowGrid(next);
  };

  return (
    <div className="w-screen h-screen flex flex-col bg-slate-950 overflow-hidden font-sans">
      <TopNavbar
        currentMode={currentMode}
        onSelectMode={(mode) => setCurrentMode(mode)}
        onOpenSpellbook={() => setIsSpellbookOpen(true)}
        activeSpellCount={activeSpellsCount}
      />

      <div className="flex-1 relative flex overflow-hidden">
        <div ref={containerRef} className="flex-1 h-full relative">
          <SceneViewport
            engine={engineRef.current}
            currentMode={currentMode}
            selectedAbility={selectedAbility}
            onSelectAbility={handleSelectAbility}
            onActivateAbility={handleCastSpell}
            onDrawPoint={handleDrawPoint}
            onDrawFinish={handleDrawFinish}
            showGrid={showGrid}
            onToggleGrid={handleToggleGrid}
          />
        </div>

        {currentMode === 'vfx_lab' && (
          <VfxLabPanel
            engine={engineRef.current}
            selectedAbility={selectedAbility}
            previewState={previewState}
            onUpdateAbilityParams={handleSelectAbility}
            onTriggerCast={() => {
              const hit = engineRef.current?.surfaceQuery.projectPoint(new THREE.Vector3(0, 0, 0));
              if (hit) handleCastPreview(hit);
            }}
            onSeekPreview={handleSeekPreview}
            onRestartPreview={handleRestartPreview}
          />
        )}

        {currentMode === 'ability_factory' && (
          <PresetBuilderPanel
            onSelectAbility={handleSelectAbility}
            selectedAbility={selectedAbility}
            onPreviewDefinition={(definition) => {
              const manager = abilityMgrRef.current;
              const engine = engineRef.current;
              if (!manager || !engine) return;
              if (manager.getPreviewState().hasPreview) {
                manager.updatePreviewDefinition(definition);
              } else {
                const target = new THREE.Vector3(0, 0, 8);
                const hit = engine.surfaceQuery.projectPoint(target);
                const origin = new THREE.Vector3(0, 1, 0);
                const point = hit ? hit.point.clone() : target;
                manager.castPreview({
                  abilityId: definition.id,
                  origin,
                  target: point,
                  direction: point.clone().sub(origin).normalize(),
                  distance: origin.distanceTo(point),
                  surface: hit,
                  seed: 0xA37E,
                }, definition);
              }
            }}
          />
        )}
        {currentMode === 'macro_lab' && (
          <SequenceLabPanel
            definitions={sequenceDefinitions}
            selectedId={selectedSequenceId}
            runtimeState={sequenceState}
            ownedInstanceCount={sequenceOwnedCount}
            onSelectSequence={handleSelectSequence}
            onRun={handleRunSequence}
            onRestart={handleRestartSequence}
            onStop={handleStopSequence}
            onPause={handlePauseSequence}
            onResume={handleResumeSequence}
            onStep={handleStepSequence}
            onImportSequence={handleImportSequence}
          />
        )}
        {currentMode === 'terraformer' && (
          <SurfaceLabPanel
            activeTool={terraformTool}
            onChangeTool={setTerraformTool}
            sculptMode={sculptMode}
            onChangeSculptMode={setSculptMode}
            mutationType={mutationType}
            onChangeMutationType={setMutationType}
            brushRadius={brushRadius}
            onChangeRadius={setBrushRadius}
            onUndo={() => terrainRef.current?.undo()}
            onRedo={() => terrainRef.current?.redo()}
            onReset={() => terrainRef.current?.resetTerrain()}
            onExportJson={() => terrainRef.current?.mutationManager.exportJson() ?? '{}'}
            onImportJson={(json) => terrainRef.current?.mutationManager.importJson(json) ?? false}
            activeMutationCount={terrainRef.current?.mutationManager.getActiveCount() ?? 0}
            canUndo={terrainRef.current?.mutationManager.canUndo() ?? false}
            canRedo={terrainRef.current?.mutationManager.canRedo() ?? false}
            environmentState={environmentState}
            onToggleEnvironment={(id, enabled) => {
              environmentRef.current?.toggle(id, enabled, 0xA37E);
              setEnvironmentState(environmentRef.current?.getState() ?? { active: [], particles: 0, charge: 0 });
            }}
          />
        )}
        {currentMode === 'telegraphs' && (
          <IndicatorLabPanel
            config={indicatorConfig}
            onChange={setIndicatorConfig}
            onClear={() => {
              indicatorMgrRef.current?.clear();
              setActiveIndicatorCount(0);
            }}
            activeCount={activeIndicatorCount}
          />
        )}
        {currentMode === 'freehand_drawing' && <FreehandPanel />}
        {currentMode === 'perf_lab' && (
          <PerformancePanel
            engine={engineRef.current}
            terrain={terrainRef.current}
            abilityMgr={abilityMgrRef.current}
            freehandCaster={freehandCasterRef.current}
            indicatorMgr={indicatorMgrRef.current}
            sequenceRuntime={sequenceRuntimeRef.current}
            sequenceEmitter={sequenceEmitterRef.current}
            environment={environmentRef.current}
          />
        )}
      </div>

      {surfaceValidationReport && (
        <div
          data-aethervfx-surface-validation={surfaceValidationReport.passed ? 'pass' : 'fail'}
          className="pointer-events-none fixed bottom-3 left-3 z-50 w-[min(34rem,calc(100vw-1.5rem))] max-h-[45vh] overflow-hidden rounded-lg border border-slate-700 bg-slate-950/95 p-3 text-xs text-slate-200 shadow-2xl backdrop-blur"
        >
          <div className="mb-2 flex items-center justify-between gap-3">
            <strong className={surfaceValidationReport.passed ? 'text-emerald-300' : 'text-red-300'}>
              Surface runtime validation: {surfaceValidationReport.passed ? 'PASS' : 'FAIL'}
            </strong>
            <span className="font-mono text-[10px] text-slate-500">
              {surfaceValidationReport.checks.filter((check) => check.passed).length}/{surfaceValidationReport.checks.length}
            </span>
          </div>
          <div className="max-h-[35vh] space-y-1 overflow-y-auto font-mono text-[10px]">
            {surfaceValidationReport.checks.map((check) => (
              <div key={check.id} className={check.passed ? 'text-slate-300' : 'text-red-300'}>
                {check.passed ? 'PASS' : 'FAIL'} · {check.label} · {check.detail}
              </div>
            ))}
          </div>
        </div>
      )}

      <PresetsModal
        isOpen={isSpellbookOpen}
        onClose={() => setIsSpellbookOpen(false)}
        onSelectAbility={handleSelectAbility}
      />
    </div>
  );
}
