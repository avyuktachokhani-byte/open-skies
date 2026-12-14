import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORLD_LAYERS, WorldLayerHost, type WorldFocus, type WorldLayer, type WorldLayerContext } from '@/engine/world/layers';

type HostContext = Omit<WorldLayerContext, 'addCredit'>;

/** The host only passes the context through; layers under test here do not read it. */
const context = { mode: 'open', e2e: { enabled: false, world: null } } as HostContext;
const focus: WorldFocus = { latRad: 0.1, lonRad: 0.2, heightM: 300 };

class Recorder implements WorldLayer {
  readonly events: string[] = [];
  ctx: WorldLayerContext | null = null;

  constructor(
    readonly name: string,
    private readonly failOn: 'start' | 'frame' | 'dispose' | null = null,
    private readonly asyncStart = false,
  ) {}

  start(ctx: WorldLayerContext): void | Promise<void> {
    this.ctx = ctx;
    this.events.push('start');
    if (this.asyncStart) {
      return Promise.resolve().then(() => {
        if (this.failOn === 'start') {
          throw new Error('async start failed');
        }
      });
    }
    if (this.failOn === 'start') {
      throw new Error('start failed');
    }
  }

  frame(where: WorldFocus, dt: number): void {
    this.events.push(`frame ${where.heightM} ${dt}`);
    if (this.failOn === 'frame') {
      throw new Error('frame failed');
    }
  }

  dispose(): void {
    this.events.push('dispose');
    if (this.failOn === 'dispose') {
      throw new Error('dispose failed');
    }
  }
}

function creditTracker() {
  const shown = new Set<string>();
  return {
    shown,
    show: (html: string) => {
      shown.add(html);
      return () => shown.delete(html);
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('WorldLayerHost', () => {
  it('starts, frames and disposes layers in order', async () => {
    const a = new Recorder('a');
    const b = new Recorder('b', null, true);
    const host = new WorldLayerHost();
    await host.start([() => a, () => b], context, creditTracker().show);
    expect(host.layerNames).toEqual(['a', 'b']);
    host.frame(focus, 0.016);
    host.dispose();
    expect(a.events).toEqual(['start', 'frame 300 0.016', 'dispose']);
    expect(b.events).toEqual(['start', 'frame 300 0.016', 'dispose']);
    host.frame(focus, 0.016);
    expect(a.events).toHaveLength(3);
  });

  it('logs a layer that throws once, disposes it, and keeps the others running', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = new Recorder('good');
    const badStart = new Recorder('bad-start', 'start');
    const badAsync = new Recorder('bad-async', 'start', true);
    const badFrame = new Recorder('bad-frame', 'frame');
    const host = new WorldLayerHost();
    await host.start(
      [
        () => badStart,
        () => good,
        () => badAsync,
        () => badFrame,
        () => {
          throw new Error('constructor failed');
        },
      ],
      context,
      creditTracker().show,
    );
    expect(host.layerNames).toEqual(['good', 'bad-frame']);
    expect(logged).toHaveBeenCalledTimes(3);
    expect(badStart.events).toEqual(['start', 'dispose']);
    expect(badAsync.events).toEqual(['start', 'dispose']);

    for (let i = 0; i < 5; i += 1) {
      host.frame(focus, 0.02);
    }
    expect(logged).toHaveBeenCalledTimes(4);
    expect(String(logged.mock.calls[3][0])).toContain('bad-frame');
    expect(badFrame.events).toEqual(['start', 'frame 300 0.02', 'dispose']);
    expect(good.events.filter((event) => event.startsWith('frame'))).toHaveLength(5);
    expect(host.layerNames).toEqual(['good']);
  });

  it('removes the credits a layer added when the layer ends, however it ends', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const credits = creditTracker();
    const keeps = new Recorder('keeps');
    const crashes = new Recorder('crashes', 'frame');
    const host = new WorldLayerHost();
    await host.start([() => keeps, () => crashes], context, credits.show);
    keeps.ctx!.addCredit('Buildings: OpenStreetMap');
    const removeEarly = keeps.ctx!.addCredit('temporary');
    crashes.ctx!.addCredit('Landmarks');
    expect([...credits.shown].sort()).toEqual(['Buildings: OpenStreetMap', 'Landmarks', 'temporary']);
    removeEarly();
    removeEarly();
    host.frame(focus, 0.02);
    expect([...credits.shown]).toEqual(['Buildings: OpenStreetMap']);
    host.dispose();
    expect(credits.shown.size).toBe(0);
  });

  it('survives a layer whose dispose throws', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = new Recorder('bad', 'dispose');
    const good = new Recorder('good');
    const host = new WorldLayerHost();
    await host.start([() => bad, () => good], context, creditTracker().show);
    expect(() => host.dispose()).not.toThrow();
    expect(good.events).toEqual(['start', 'dispose']);
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('does not frame a layer whose host was disposed while it was starting', async () => {
    let finish: () => void = () => {};
    const slow: WorldLayer = {
      name: 'slow',
      start: () => new Promise<void>((resolve) => (finish = resolve)),
      frame: vi.fn(),
      dispose: vi.fn(),
    };
    const host = new WorldLayerHost();
    const started = host.start([() => slow], context, creditTracker().show);
    host.dispose();
    finish();
    await started;
    host.frame(focus, 0.02);
    expect(slow.frame).not.toHaveBeenCalled();
    expect(slow.dispose).toHaveBeenCalledTimes(1);
  });

  it('the registry holds factories, so every start gets fresh layers', () => {
    expect(Array.isArray(WORLD_LAYERS)).toBe(true);
    for (const factory of WORLD_LAYERS) {
      expect(typeof factory).toBe('function');
    }
  });
});
