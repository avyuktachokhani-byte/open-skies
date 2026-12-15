import { beforeEach, describe, expect, it } from 'vitest';
import { connectOverlaysToEngine, mountGameUi, opensOnMainMenu, type PausableEngine } from '@/components/menu/overlayEngine';
import { startFlight, type FlightStarter } from '@/components/menu/startFlight';
import type { EngineSettings } from '@/engine/Engine';
import type { SpawnRequest, SpawnResult } from '@/engine/flight/FlightSystem';
import { APPROACH_AGL_M, planApproach } from '@/lib/approach';
import { DEFAULT_SETTINGS, settingsStore } from '@/state/settingsStore';
import {
  HERE,
  INITIAL_UI_STATE,
  closeAllOverlays,
  closeOverlay,
  openMainMenu,
  openOverlay,
  topOverlay,
  uiStore,
  updateMenuDraft,
  type FlightPlace,
} from '@/state/uiStore';

const EIFFEL: FlightPlace = { kind: 'landmark', id: 'eiffel-tower', name: 'Eiffel Tower', latDeg: 48.8584, lonDeg: 2.2945 };

beforeEach(() => {
  uiStore.setState(INITIAL_UI_STATE, true);
  settingsStore.setState({ ...DEFAULT_SETTINGS, hydrated: false }, true);
});

describe('overlay stack', () => {
  it('stacks overlays and replaces one of the same kind on top', () => {
    openOverlay({ kind: 'pause' });
    openOverlay({ kind: 'settings', tab: 'graphics' });
    openOverlay({ kind: 'settings', tab: 'audio' });
    expect(uiStore.getState().overlays).toEqual([{ kind: 'pause' }, { kind: 'settings', tab: 'audio' }]);
    expect(topOverlay(uiStore.getState())).toEqual({ kind: 'settings', tab: 'audio' });
    expect(closeOverlay()).toBe(true);
    expect(topOverlay(uiStore.getState())).toEqual({ kind: 'pause' });
  });

  it('keeps the main menu open until the first flight', () => {
    openMainMenu('aircraft', { aircraftId: 'c172s', handlingMode: 'assisted' });
    openOverlay({ kind: 'settings', tab: 'units' });
    // Settings over the menu close normally...
    expect(closeOverlay()).toBe(true);
    // ...but the menu itself has nothing to go back to yet.
    expect(closeOverlay()).toBe(false);
    expect(topOverlay(uiStore.getState())?.kind).toBe('main-menu');

    uiStore.setState({ started: true });
    expect(closeOverlay()).toBe(true);
    expect(uiStore.getState().overlays).toEqual([]);
    expect(closeOverlay()).toBe(false);
  });

  it('opens the main menu with the current aircraft, and "Where I am" only once flying', () => {
    updateMenuDraft({ target: EIFFEL });
    openMainMenu('aircraft', { aircraftId: 'b789', handlingMode: 'realistic' }, { keepPosition: true });
    expect(uiStore.getState().menu).toMatchObject({ step: 'aircraft', aircraftId: 'b789', handlingMode: 'realistic', target: EIFFEL });

    uiStore.setState({ started: true });
    openMainMenu('aircraft', { aircraftId: 'a359', handlingMode: 'assisted' }, { keepPosition: true });
    expect(uiStore.getState().menu.target).toEqual(HERE);
    openMainMenu('location', { aircraftId: 'a359', handlingMode: 'assisted' });
    expect(uiStore.getState().menu).toMatchObject({ step: 'location', target: HERE });
    // The same kind on top is replaced, not stacked.
    expect(uiStore.getState().overlays).toEqual([{ kind: 'main-menu' }]);
  });
});

class FakeEngine implements PausableEngine {
  paused = false;
  keyboard = true;
  setPaused(paused: boolean): void {
    this.paused = paused;
  }
  setKeyboardEnabled(enabled: boolean): void {
    this.keyboard = enabled;
  }
}

describe('overlays and the engine', () => {
  it('holds the aircraft and the keyboard while the app opens on the main menu', () => {
    const engine = new FakeEngine();
    openMainMenu('aircraft', { aircraftId: 'c172s', handlingMode: 'assisted' });
    const stop = connectOverlaysToEngine(engine);
    expect(engine).toMatchObject({ paused: true, keyboard: false });
    closeAllOverlays(true);
    expect(engine).toMatchObject({ paused: false, keyboard: true });
    stop();
  });

  it('pauses while a menu is open and restores the earlier pause state on close', () => {
    const engine = new FakeEngine();
    const stop = connectOverlaysToEngine(engine);
    expect(engine).toMatchObject({ paused: false, keyboard: true });

    openOverlay({ kind: 'pause' });
    openOverlay({ kind: 'settings', tab: 'controls' });
    expect(engine).toMatchObject({ paused: true, keyboard: false });
    closeOverlay();
    expect(engine).toMatchObject({ paused: true, keyboard: false });
    closeOverlay();
    expect(engine).toMatchObject({ paused: false, keyboard: true });

    // Paused with P, then settings from the toolbar: still paused afterwards.
    engine.paused = true;
    openOverlay({ kind: 'settings', tab: 'units' });
    closeOverlay();
    expect(engine).toMatchObject({ paused: true, keyboard: true });

    // "Resume" and "Fly" always let it run.
    openOverlay({ kind: 'pause' });
    closeAllOverlays(true);
    expect(engine.paused).toBe(false);

    stop();
    openOverlay({ kind: 'pause' });
    expect(engine).toMatchObject({ paused: false, keyboard: true });
  });
});

describe('GameUi mounting (React development double mount)', () => {
  const current = () => ({ aircraftId: 'c172s' as const, handlingMode: 'assisted' as const });

  it('hands the engine back unpaused when it stops following the overlays while one is open', () => {
    const engine = new FakeEngine();
    const stop = connectOverlaysToEngine(engine);
    openMainMenu('aircraft', current());
    expect(engine).toMatchObject({ paused: true, keyboard: false });
    stop();
    expect(engine).toMatchObject({ paused: false, keyboard: true });
    // Paused with P before the overlay: stays paused.
    engine.paused = true;
    const again = connectOverlaysToEngine(engine);
    again();
    expect(engine).toMatchObject({ paused: true, keyboard: true });
  });

  it('mount, unmount, mount for the same engine: one main menu, the draft kept, the engine held once', () => {
    const engine = new FakeEngine();
    const unmount = mountGameUi(engine, '', current);
    expect(uiStore.getState()).toMatchObject({ overlays: [{ kind: 'main-menu' }], started: false });
    expect(engine).toMatchObject({ paused: true, keyboard: false });
    // A component's passive effect between the two mounts (a share link opening the room step).
    updateMenuDraft({ step: 'session', session: 'room' });
    unmount();
    expect(engine).toMatchObject({ paused: false, keyboard: true });

    const unmountAgain = mountGameUi(engine, '', current);
    expect(uiStore.getState()).toMatchObject({ overlays: [{ kind: 'main-menu' }], menu: { step: 'session', session: 'room' } });
    expect(engine).toMatchObject({ paused: true, keyboard: false });
    // Flying from the menu lets the simulation run and gives the keys back.
    closeAllOverlays(true);
    expect(engine).toMatchObject({ paused: false, keyboard: true });
    // Closing the pause menu with X goes back to how it was (not paused): no stray pause left
    // from the first mount.
    openOverlay({ kind: 'pause' });
    closeOverlay();
    expect(engine).toMatchObject({ paused: false, keyboard: true });
    unmountAgain();
  });

  it('starts afresh for a new engine (retry after a failure), and flies at once in e2e runs', () => {
    const first = new FakeEngine();
    mountGameUi(first, '', current)();
    uiStore.setState({ started: true, overlays: [{ kind: 'pause' }] });

    const second = new FakeEngine();
    const unmount = mountGameUi(second, '?e2e=1', current);
    expect(uiStore.getState()).toMatchObject({ overlays: [], started: true });
    expect(second).toMatchObject({ paused: false, keyboard: true });
    unmount();
  });
});

describe('opensOnMainMenu', () => {
  it('opens on the menu except in end-to-end runs that do not ask for it', () => {
    expect(opensOnMainMenu('')).toBe(true);
    expect(opensOnMainMenu('?world=offline')).toBe(true);
    expect(opensOnMainMenu('?e2e=1')).toBe(false);
    expect(opensOnMainMenu('?e2e=1&world=offline')).toBe(false);
    expect(opensOnMainMenu('?e2e=1&menu=1&world=offline')).toBe(true);
    expect(opensOnMainMenu('?e2e=0')).toBe(true);
  });
});

class FakeFlight implements FlightStarter {
  telemetry = { latDeg: 51.5, lonDeg: -0.12 };
  applied: EngineSettings[] = [];
  spawns: SpawnRequest[] = [];
  private release: ((result: SpawnResult) => void) | null = null;

  applySettings(settings: EngineSettings): void {
    this.applied.push(settings);
  }

  spawn(request: SpawnRequest): Promise<SpawnResult> {
    this.spawns.push(request);
    return new Promise((resolve) => {
      this.release = resolve;
    });
  }

  finishSpawn(): void {
    this.release?.({ released: true, mode: 'air', estimated: false, groundHeightM: 80, altM: 680 });
  }
}

describe('startFlight', () => {
  it('applies the choices and places the aircraft on the approach, from the south on the first flight', async () => {
    const engine = new FakeFlight();
    openMainMenu('session', { aircraftId: 'c172s', handlingMode: 'assisted' });
    const flying = startFlight(engine, { aircraftId: 'a320neo', handlingMode: 'realistic', target: EIFFEL });

    expect(engine.applied).toEqual([{ aircraft: 'a320neo', handlingMode: 'realistic' }]);
    expect(settingsStore.getState()).toMatchObject({ aircraft: 'a320neo', handlingMode: 'realistic' });
    const plan = planApproach(EIFFEL, null);
    expect(engine.spawns).toEqual([
      { latDeg: plan.latDeg, lonDeg: plan.lonDeg, headingDeg: plan.headingDeg, mode: 'air', aglM: APPROACH_AGL_M },
    ]);
    expect(plan.basis).toBe('south');
    // The menu is gone and the spawn card names the place while the ground loads.
    expect(uiStore.getState()).toMatchObject({ overlays: [], started: true, resumeOnClose: true, destination: 'Eiffel Tower' });

    engine.finishSpawn();
    await expect(flying).resolves.toMatchObject({ released: true });
    expect(uiStore.getState().destination).toBeNull();
  });

  it('keeps the direction of travel once flying', async () => {
    const engine = new FakeFlight();
    uiStore.setState({ started: true });
    const flying = startFlight(engine, { aircraftId: 'c172s', handlingMode: 'assisted', target: EIFFEL });
    const plan = planApproach(EIFFEL, engine.telemetry);
    expect(plan.basis).toBe('current-position');
    expect(engine.spawns[0].headingDeg).toBeCloseTo(plan.headingDeg, 9);
    engine.finishSpawn();
    await flying;
  });

  it('only changes the aircraft for "Where I am"', async () => {
    const engine = new FakeFlight();
    uiStore.setState({ started: true });
    openMainMenu('aircraft', { aircraftId: 'c172s', handlingMode: 'assisted' }, { keepPosition: true });
    await expect(startFlight(engine, { aircraftId: 'da62', handlingMode: 'assisted', target: HERE })).resolves.toBeNull();
    expect(engine.applied).toEqual([{ aircraft: 'da62', handlingMode: 'assisted' }]);
    expect(engine.spawns).toEqual([]);
    expect(uiStore.getState()).toMatchObject({ overlays: [], resumeOnClose: true, destination: null });
  });
});
