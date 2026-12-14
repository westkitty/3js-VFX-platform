/** Deterministic semantic sequence interpreter with bounded runtime debugging. */
import { SeededRandom } from '../core/SeededRandom';
import {
  SequenceDefinition, SequenceNode, isContainerNode, leafDuration, nodeDuration,
} from './SequenceModel';

export type SequenceStatus = 'idle' | 'running' | 'paused' | 'complete' | 'failed';
export type SequenceTraceKind = 'enter' | 'complete' | 'emit' | 'pause' | 'resume' | 'failure';

export interface SequenceEmitEvent {
  abilityId: string;
  nodeId: string;
  seed: number;
  elapsed: number;
}

export interface SequenceTraceEvent {
  index: number;
  kind: SequenceTraceKind;
  elapsed: number;
  nodeId?: string;
  nodeType?: SequenceNode['type'];
  abilityId?: string;
  message?: string;
}

export interface SequenceEmitter {
  emit(event: SequenceEmitEvent): boolean | void;
  cancelAll?(): void;
}

export interface SequenceRuntimeState {
  status: SequenceStatus;
  elapsed: number;
  duration: number;
  activeNodeIds: string[];
  completedNodeIds: string[];
  waitingNodeIds: string[];
  nodeProgress: Record<string, number>;
  emitCount: number;
  lastEmit: SequenceEmitEvent | null;
  failure: string | null;
  trace: SequenceTraceEvent[];
}

interface NodeRuntime {
  node: SequenceNode;
  children: NodeRuntime[];
  elapsed: number;
  entered: boolean;
  complete: boolean;
}

const TRACE_LIMIT = 256;

function buildRuntimeTree(node: SequenceNode): NodeRuntime {
  return { node, children: isContainerNode(node) ? node.children.map(buildRuntimeTree) : [], elapsed: 0, entered: false, complete: false };
}

export class SequenceRuntime {
  private definition: SequenceDefinition | null = null;
  private tree: NodeRuntime | null = null;
  private random = new SeededRandom(0);
  private status: SequenceStatus = 'idle';
  private elapsed = 0;
  private duration = 0;
  private emitCount = 0;
  private lastEmit: SequenceEmitEvent | null = null;
  private failure: string | null = null;
  private trace: SequenceTraceEvent[] = [];
  private frameStartElapsed = 0;
  private frameDt = 0;

  constructor(private readonly emitter: SequenceEmitter) {}

  public load(definition: SequenceDefinition): void {
    this.emitter.cancelAll?.();
    this.definition = definition;
    this.duration = nodeDuration(definition.root);
    this.reset();
  }

  public getDefinition(): SequenceDefinition | null { return this.definition; }

  public reset(): void {
    if (!this.definition) return;
    this.tree = buildRuntimeTree(this.definition.root);
    this.random.reset(this.definition.seed);
    this.elapsed = 0;
    this.emitCount = 0;
    this.lastEmit = null;
    this.failure = null;
    this.trace = [];
    this.status = 'idle';
  }

  public start(): void {
    if (!this.definition) return;
    this.reset();
    this.status = 'running';
  }

  public restart(): void {
    this.emitter.cancelAll?.();
    this.start();
  }

  public stop(): void {
    this.emitter.cancelAll?.();
    this.reset();
  }

  public pause(): void {
    if (this.status !== 'running') return;
    this.status = 'paused';
    this.pushTrace({ kind: 'pause', elapsed: this.elapsed });
  }

  public resume(): void {
    if (this.status !== 'paused') return;
    this.status = 'running';
    this.pushTrace({ kind: 'resume', elapsed: this.elapsed });
  }

  public step(dt = 1 / 60): SequenceRuntimeState {
    if (!this.definition || this.status === 'complete' || this.status === 'failed') return this.getState();
    if (this.status === 'idle') this.status = 'paused';
    const returnToPaused = this.status === 'paused';
    this.status = 'running';
    this.advance(dt);
    if (returnToPaused && this.status === 'running') this.status = 'paused';
    return this.getState();
  }

  private hasFailed(): boolean { return this.status === 'failed'; }

  public advance(dt: number): boolean {
    if (this.status !== 'running' || !this.tree) return false;
    const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    this.frameStartElapsed = this.elapsed;
    this.frameDt = safeDt;
    const leftover = this.advanceNode(this.tree, safeDt);
    if (this.hasFailed()) return false;
    this.elapsed += safeDt - (this.tree.complete ? leftover : 0);
    if (this.tree.complete) {
      this.status = 'complete';
      return false;
    }
    return true;
  }

  private advanceNode(runtime: NodeRuntime, dt: number): number {
    if (this.status === 'failed' || runtime.complete) return dt;
    if (!runtime.entered) {
      runtime.entered = true;
      const enteredAt = this.frameStartElapsed + (this.frameDt - dt);
      this.pushTrace({ kind: 'enter', elapsed: enteredAt, nodeId: runtime.node.id, nodeType: runtime.node.type });
      this.onEnter(runtime, enteredAt);
      if (this.hasFailed()) return dt;
    }
    if (!isContainerNode(runtime.node)) return this.advanceLeaf(runtime, dt);
    if (runtime.node.type === 'sequence') return this.advanceSequence(runtime, dt);
    return this.advanceParallel(runtime, dt);
  }

  private completeNode(runtime: NodeRuntime, elapsedAtComplete: number): void {
    if (runtime.complete) return;
    runtime.complete = true;
    this.pushTrace({
      kind: 'complete', elapsed: elapsedAtComplete,
      nodeId: runtime.node.id, nodeType: runtime.node.type,
    });
  }

  private advanceLeaf(runtime: NodeRuntime, dt: number): number {
    const duration = leafDuration(runtime.node);
    runtime.elapsed += dt;
    if (runtime.elapsed >= duration) {
      const leftover = runtime.elapsed - duration;
      this.completeNode(runtime, this.frameStartElapsed + (this.frameDt - leftover));
      return leftover;
    }
    return 0;
  }

  private advanceSequence(runtime: NodeRuntime, dt: number): number {
    let remaining = dt;
    for (const child of runtime.children) {
      if (child.complete) continue;
      remaining = this.advanceNode(child, remaining);
      if (this.status === 'failed') return remaining;
      if (!child.complete) {
        runtime.elapsed += dt;
        return 0;
      }
    }
    runtime.elapsed += dt - remaining;
    this.completeNode(runtime, this.frameStartElapsed + (this.frameDt - remaining));
    return remaining;
  }

  private advanceParallel(runtime: NodeRuntime, dt: number): number {
    const leftovers: number[] = [];
    for (const child of runtime.children) {
      if (child.complete) { leftovers.push(dt); continue; }
      const leftover = this.advanceNode(child, dt);
      if (this.hasFailed()) return dt;
      leftovers.push(child.complete ? leftover : 0);
    }
    if (runtime.children.length === 0) {
      this.completeNode(runtime, this.frameStartElapsed);
      return dt;
    }
    const join = runtime.node.type === 'parallel' ? runtime.node.join ?? 'all' : 'all';
    const completedLeftovers = leftovers.filter((_, index) => runtime.children[index].complete);
    if (join === 'any') {
      if (completedLeftovers.length === 0) { runtime.elapsed += dt; return 0; }
      const leftover = Math.max(...completedLeftovers);
      runtime.elapsed += dt - leftover;
      this.completeNode(runtime, this.frameStartElapsed + (this.frameDt - leftover));
      return leftover;
    }
    if (!runtime.children.every((child) => child.complete)) { runtime.elapsed += dt; return 0; }
    const leftover = Math.min(...completedLeftovers);
    runtime.elapsed += dt - leftover;
    this.completeNode(runtime, this.frameStartElapsed + (this.frameDt - leftover));
    return leftover;
  }

  private onEnter(runtime: NodeRuntime, elapsedAtEntry: number): void {
    if (!('abilityId' in runtime.node) || typeof runtime.node.abilityId !== 'string') return;
    const event: SequenceEmitEvent = {
      abilityId: runtime.node.abilityId,
      nodeId: runtime.node.id,
      seed: Math.floor(this.random.next() * 0xffffffff),
      elapsed: elapsedAtEntry,
    };
    this.emitCount += 1;
    this.lastEmit = event;
    this.pushTrace({
      kind: 'emit', elapsed: elapsedAtEntry, nodeId: runtime.node.id,
      nodeType: runtime.node.type, abilityId: event.abilityId,
    });
    const accepted = this.emitter.emit(event);
    if (accepted === false) {
      this.failure = `missing ability reference: ${event.abilityId}`;
      this.status = 'failed';
      this.pushTrace({
        kind: 'failure', elapsed: elapsedAtEntry, nodeId: runtime.node.id,
        nodeType: runtime.node.type, abilityId: event.abilityId, message: this.failure,
      });
    }
  }

  private pushTrace(event: Omit<SequenceTraceEvent, 'index'>): void {
    this.trace.push({ index: this.trace.length === 0 ? 0 : this.trace[this.trace.length - 1].index + 1, ...event });
    if (this.trace.length > TRACE_LIMIT) this.trace.shift();
  }

  public exportTrace(pretty = true): string {
    return JSON.stringify({
      schemaVersion: '1.0.0',
      sequenceId: this.definition?.id ?? null,
      status: this.status,
      elapsed: this.elapsed,
      failure: this.failure,
      events: this.trace,
    }, null, pretty ? 2 : 0);
  }

  public getState(): SequenceRuntimeState {
    const activeNodeIds: string[] = [];
    const completedNodeIds: string[] = [];
    const waitingNodeIds: string[] = [];
    const nodeProgress: Record<string, number> = {};
    const walk = (runtime: NodeRuntime) => {
      if (runtime.complete) {
        completedNodeIds.push(runtime.node.id);
        nodeProgress[runtime.node.id] = 1;
      } else if (runtime.entered) {
        activeNodeIds.push(runtime.node.id);
        if (runtime.node.type === 'wait') waitingNodeIds.push(runtime.node.id);
        const total = isContainerNode(runtime.node) ? nodeDuration(runtime.node) : leafDuration(runtime.node);
        nodeProgress[runtime.node.id] = total > 0 ? Math.min(1, runtime.elapsed / total) : 0;
      }
      runtime.children.forEach(walk);
    };
    if (this.tree) walk(this.tree);
    return {
      status: this.status, elapsed: this.elapsed, duration: this.duration,
      activeNodeIds, completedNodeIds, waitingNodeIds, nodeProgress,
      emitCount: this.emitCount, lastEmit: this.lastEmit,
      failure: this.failure, trace: this.trace.map((event) => ({ ...event })),
    };
  }
}
