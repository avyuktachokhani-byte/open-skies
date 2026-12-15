import { beforeEach, describe, expect, it, vi } from 'vitest';

type SettingsModule = typeof import('@/state/settingsStore');

/** The store is a module singleton; each test gets a fresh copy. */
async function freshModule(): Promise<SettingsModule> {
  vi.resetModules();
  return import('@/state/settingsStore');
}

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('settings parsing', () => {
  let settings: SettingsModule;
  beforeEach(async () => {
    settings = await freshModule();
  });

  it('defaults to automatic quality, the banner showing, aviation units and the C172S, assisted', () => {
    expect(settings.DEFAULT_SETTINGS).toEqual({
      graphicsQuality: 'auto',
      sceneryBannerDismissed: false,
      units: 'aviation',
      aircraft: 'c172s',
      handlingMode: 'assisted',
      invertPitch: false,
      keyBindings: {},
      showDebug: false,
      touchControls: 'auto',
      audio: { master: 0.8, engine: 0.8, environment: 0.6, warnings: 1, muted: false },
    });
  });

  it('yields the defaults for missing, empty or corrupt data', () => {
    for (const raw of [null, undefined, '', 'not json', '{', '42', 'null', '[]', '"auto"', '{"settings":{}}']) {
      expect(settings.parseStoredSettings(raw)).toEqual(settings.DEFAULT_SETTINGS);
    }
  });

  it('yields the defaults for a malformed envelope', () => {
    for (const envelope of [
      { version: '1', settings: {} },
      { version: -1, settings: {} },
      { version: 1.5, settings: {} },
      { version: 1, settings: null },
      { version: 1, settings: 'high' },
    ]) {
      expect(settings.parseStoredSettings(JSON.stringify(envelope))).toEqual(settings.DEFAULT_SETTINGS);
    }
  });

  it('reads back what it wrote', () => {
    const saved = {
      ...settings.DEFAULT_SETTINGS,
      graphicsQuality: 'ultra',
      sceneryBannerDismissed: true,
      units: 'metric',
      aircraft: 'a320neo',
      handlingMode: 'realistic',
      invertPitch: true,
      keyBindings: { gear: ['KeyL'], pitchUp: ['ArrowDown', 'KeyS'] },
      showDebug: true,
    } as const;
    const raw = settings.serialiseSettings(saved);
    expect(JSON.parse(raw)).toEqual({ version: settings.SETTINGS_VERSION, settings: saved });
    expect(settings.parseStoredSettings(raw)).toEqual(saved);
  });

  it('keeps the valid fields when one field is invalid', () => {
    const raw = JSON.stringify({
      version: 1,
      settings: { graphicsQuality: 'ludicrous', sceneryBannerDismissed: true },
    });
    expect(settings.parseStoredSettings(raw)).toEqual({
      ...settings.DEFAULT_SETTINGS,
      graphicsQuality: 'auto',
      sceneryBannerDismissed: true,
    });

    const wrongType = JSON.stringify({ version: 1, settings: { graphicsQuality: 'low', sceneryBannerDismissed: 'yes' } });
    expect(settings.parseStoredSettings(wrongType)).toEqual({
      ...settings.DEFAULT_SETTINGS,
      graphicsQuality: 'low',
      sceneryBannerDismissed: false,
    });
  });

  it('fills in fields an older save does not have and drops fields it does not know', () => {
    const raw = JSON.stringify({ version: 0, settings: { graphicsQuality: 'medium', retired: 123 } });
    expect(settings.parseStoredSettings(raw)).toEqual({
      ...settings.DEFAULT_SETTINGS,
      graphicsQuality: 'medium',
      sceneryBannerDismissed: false,
    });
  });

  it('cleans stored key bindings: unknown actions, malformed codes and duplicates are dropped', () => {
    const raw = JSON.stringify({
      version: 1,
      settings: {
        keyBindings: { gear: ['KeyL', 'KeyL', 'bad code!', 7], fly: ['KeyZ'], brake: [] },
        aircraft: 'concorde',
        units: 'metric',
      },
    });
    expect(settings.parseStoredSettings(raw)).toEqual({
      ...settings.DEFAULT_SETTINGS,
      units: 'metric',
      keyBindings: { gear: ['KeyL'], brake: [] },
    });
  });

  it('does not trust a save written by a newer build', () => {
    const raw = JSON.stringify({
      version: settings.SETTINGS_VERSION + 1,
      settings: { graphicsQuality: 'low', sceneryBannerDismissed: true },
    });
    expect(settings.parseStoredSettings(raw)).toEqual(settings.DEFAULT_SETTINGS);
  });
});

describe('settings store', () => {
  it('starts from the defaults, unhydrated, so server and first client render agree', async () => {
    const settings = await freshModule();
    expect(settings.settingsStore.getState()).toEqual({ ...settings.DEFAULT_SETTINGS, hydrated: false });
  });

  it('hydrates from storage', async () => {
    const settings = await freshModule();
    const storage = fakeStorage({
      [settings.SETTINGS_STORAGE_KEY]: JSON.stringify({
        version: 1,
        settings: { graphicsQuality: 'low', sceneryBannerDismissed: true },
      }),
    });
    settings.hydrateSettings(storage);
    expect(settings.settingsStore.getState()).toEqual({
      ...settings.DEFAULT_SETTINGS,
      graphicsQuality: 'low',
      sceneryBannerDismissed: true,
      hydrated: true,
    });
  });

  it('saves changes as a versioned envelope without the hydrated flag', async () => {
    const settings = await freshModule();
    const storage = fakeStorage();
    settings.hydrateSettings(storage);
    settings.updateSettings({ graphicsQuality: 'high' });

    expect(settings.settingsStore.getState().graphicsQuality).toBe('high');
    expect(JSON.parse(storage.data.get(settings.SETTINGS_STORAGE_KEY) ?? '')).toEqual({
      version: settings.SETTINGS_VERSION,
      settings: { ...settings.DEFAULT_SETTINGS, graphicsQuality: 'high' },
    });

    // A later session reads the same values back.
    const next = await freshModule();
    next.hydrateSettings(storage);
    expect(next.settingsStore.getState().graphicsQuality).toBe('high');
  });

  it('does not write before hydration, so defaults never overwrite a save', async () => {
    const settings = await freshModule();
    const storage = fakeStorage();
    settings.updateSettings({ sceneryBannerDismissed: true });
    expect(storage.data.size).toBe(0);
    expect(settings.settingsStore.getState().sceneryBannerDismissed).toBe(true);
  });

  it('hydrating twice with the same storage does not discard unsaved state', async () => {
    const settings = await freshModule();
    const storage = fakeStorage();
    settings.hydrateSettings(storage);
    settings.settingsStore.setState({ graphicsQuality: 'ultra' });
    settings.hydrateSettings(storage);
    expect(settings.settingsStore.getState().graphicsQuality).toBe('ultra');
  });

  it('works without any storage', async () => {
    const settings = await freshModule();
    settings.hydrateSettings(null);
    expect(settings.settingsStore.getState()).toEqual({ ...settings.DEFAULT_SETTINGS, hydrated: true });
    expect(() => settings.updateSettings({ graphicsQuality: 'medium' })).not.toThrow();
    expect(settings.settingsStore.getState().graphicsQuality).toBe('medium');
  });

  it('survives storage that throws on read and on write', async () => {
    const settings = await freshModule();
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(() => settings.hydrateSettings(blocked)).not.toThrow();
    expect(settings.settingsStore.getState()).toEqual({ ...settings.DEFAULT_SETTINGS, hydrated: true });
    expect(() => settings.updateSettings({ graphicsQuality: 'low' })).not.toThrow();
    expect(settings.settingsStore.getState().graphicsQuality).toBe('low');
  });

  it('notifies subscribers', async () => {
    const settings = await freshModule();
    settings.hydrateSettings(fakeStorage());
    const seen: string[] = [];
    const unsubscribe = settings.settingsStore.subscribe((state) => seen.push(state.graphicsQuality));
    settings.updateSettings({ graphicsQuality: 'low' });
    unsubscribe();
    settings.updateSettings({ graphicsQuality: 'high' });
    expect(seen).toEqual(['low']);
  });
});

describe('on-screen controls and sound settings (round 3)', () => {
  it('an old save without them keeps its values and gets the defaults for the new fields', async () => {
    const settings = await freshModule();
    const phaseOneSave = JSON.stringify({
      version: 1,
      settings: {
        graphicsQuality: 'high',
        sceneryBannerDismissed: true,
        units: 'metric',
        aircraft: 'b789',
        handlingMode: 'realistic',
        invertPitch: true,
        keyBindings: { gear: ['KeyL'] },
        showDebug: true,
      },
    });
    expect(settings.parseStoredSettings(phaseOneSave)).toEqual({
      graphicsQuality: 'high',
      sceneryBannerDismissed: true,
      units: 'metric',
      aircraft: 'b789',
      handlingMode: 'realistic',
      invertPitch: true,
      keyBindings: { gear: ['KeyL'] },
      showDebug: true,
      touchControls: 'auto',
      audio: settings.DEFAULT_AUDIO,
    });
  });

  it('reads valid values back and replaces invalid ones field by field', async () => {
    const settings = await freshModule();
    const raw = JSON.stringify({
      version: 1,
      settings: {
        touchControls: 'always',
        audio: { master: 0.25, engine: 'loud', environment: 3, warnings: -1, muted: true },
      },
    });
    const parsed = settings.parseStoredSettings(raw);
    expect(parsed.touchControls).toBe('always');
    // Out-of-range volumes are clamped; a wrong type falls back to that field's default.
    expect(parsed.audio).toEqual({ master: 0.25, engine: 0.8, environment: 1, warnings: 0, muted: true });

    for (const audio of [null, 'off', 7, []]) {
      const bad = JSON.stringify({ version: 1, settings: { touchControls: 'sometimes', audio } });
      const result = settings.parseStoredSettings(bad);
      expect(result.touchControls).toBe('auto');
      expect(result.audio).toEqual(settings.DEFAULT_AUDIO);
    }
  });

  it('updateAudio changes only the given sound settings and saves them', async () => {
    const settings = await freshModule();
    const storage = fakeStorage();
    settings.hydrateSettings(storage);
    settings.updateAudio({ engine: 0.3 });
    settings.updateAudio({ muted: true });
    expect(settings.settingsStore.getState().audio).toEqual({ ...settings.DEFAULT_AUDIO, engine: 0.3, muted: true });
    const next = await freshModule();
    next.hydrateSettings(storage);
    expect(next.settingsStore.getState().audio).toEqual({ ...settings.DEFAULT_AUDIO, engine: 0.3, muted: true });
  });
});
