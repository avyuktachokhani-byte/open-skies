import { afterEach, describe, expect, it } from 'vitest';
import { carryOutGoto, gotoPlace, withDestination, type GotoEngine } from '@/components/multiplayer/goto';
import type { SpawnRequest, SpawnResult } from '@/engine/flight/FlightSystem';
import { planApproach } from '@/lib/approach';
import { flightStore } from '@/state/flightStore';
import type { GotoRequest } from '@/state/multiplayerStore';
import { INITIAL_UI_STATE, uiStore } from '@/state/uiStore';

const REQUEST: GotoRequest = { seq: 7, fromId: 'Host_001', nick: 'Alice', latDeg: 48.8584, lonDeg: 2.2945, label: 'Eiffel Tower' };

/** An engine that records spawns and lets the test finish them. */
function fakeEngine(at = { latDeg: 48.5, lonDeg: 2.0 }) {
  const spawns: SpawnRequest[] = [];
  let finish: (result: SpawnResult) => void = () => undefined;
  const engine: GotoEngine = {
    spawn: (request) => {
      spawns.push(request);
      return new Promise<SpawnResult>((resolve) => {
        finish = resolve;
      });
    },
    telemetry: at,
  };
  return { engine, spawns, finish: (result: SpawnResult) => finish(result) };
}

afterEach(() => {
  uiStore.setState(INITIAL_UI_STATE, true);
  flightStore.setState({ mapOpen: false, teleportOpen: false });
});

describe('the host\'s "Everyone go to…" on this player\'s side', () => {
  it('names the place, or says whose choice it was', () => {
    expect(gotoPlace(REQUEST)).toEqual({
      kind: 'place',
      id: 'goto-7',
      name: 'Eiffel Tower',
      detail: 'Sent by Alice',
      latDeg: 48.8584,
      lonDeg: 2.2945,
    });
    expect(gotoPlace({ ...REQUEST, label: '' }).name).toBe("Alice's choice");
  });

  it('in flight: flies there by the usual approach rule, showing "Flying to" until placed', async () => {
    uiStore.setState({ started: true });
    flightStore.setState({ mapOpen: true });
    const { engine, spawns, finish } = fakeEngine();
    const done = carryOutGoto(engine, REQUEST);
    const approach = planApproach(gotoPlace(REQUEST), engine.telemetry);
    expect(spawns).toEqual([
      { latDeg: approach.latDeg, lonDeg: approach.lonDeg, headingDeg: approach.headingDeg, mode: 'air', aglM: approach.aglM },
    ]);
    expect(uiStore.getState().destination).toBe('Eiffel Tower');
    expect(flightStore.getState().mapOpen).toBe(false);
    const result: SpawnResult = { released: true, mode: 'air', estimated: false, groundHeightM: 35, altM: 1200 };
    finish(result);
    await expect(done).resolves.toBe(result);
    expect(uiStore.getState().destination).toBeNull();
  });

  it('before the first flight: becomes the main menu\'s start location instead', async () => {
    const { engine, spawns } = fakeEngine();
    await expect(carryOutGoto(engine, REQUEST)).resolves.toBeNull();
    expect(spawns).toEqual([]);
    expect(uiStore.getState().menu.target).toEqual(gotoPlace(REQUEST));
  });

  it('a newer destination is not cleared by an older spawn finishing', async () => {
    let finish: () => void = () => undefined;
    const first = withDestination('Paris', new Promise<void>((resolve) => (finish = resolve)));
    uiStore.setState({ destination: 'Rome' });
    finish();
    await first;
    expect(uiStore.getState().destination).toBe('Rome');
  });

  it('clears the destination when the spawn fails', async () => {
    const failing = withDestination('Paris', Promise.reject(new Error('no ground')));
    await expect(failing).rejects.toThrow('no ground');
    expect(uiStore.getState().destination).toBeNull();
  });
});
