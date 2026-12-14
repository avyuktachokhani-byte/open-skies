/**
 * Player settings, persisted to localStorage.
 *
 * SSR-safe: the store always starts from DEFAULT_SETTINGS (so server and first client render
 * agree) and `hydrateSettings()` loads the saved values after mount. Storage access is guarded
 * everywhere because localStorage can be missing, blocked (private mode, disabled cookies) or full.
 *
 * Versioned: the stored envelope is `{ version, settings }`. To add a setting, add a field with
 * a `.catch(default)` to `settingsSchema` (old saves then pick up the default). To change the
 * meaning or shape of an existing field, bump SETTINGS_VERSION and extend `migrate`.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { z } from 'zod';
import { sanitizeOverrides, type KeyBindingOverrides } from '@/engine/input/bindings';
import { QUALITY_CHOICES } from '@/engine/world/quality';
import { UNIT_SYSTEMS } from '@/lib/units';
import { AIRCRAFT_IDS } from '@/sim/types';

export const SETTINGS_VERSION = 1;
export const SETTINGS_STORAGE_KEY = 'open-skies.settings';

const settingsSchema = z.object({
  /** Graphics quality tier, or 'auto' to let the engine hold the frame-rate target. */
  graphicsQuality: z.enum(QUALITY_CHOICES).catch('auto'),
  /** The player dismissed the scenery banner (it stays recallable from its chip). */
  sceneryBannerDismissed: z.boolean().catch(false),
  /** Units of the HUD readouts: aviation (kt, ft, fpm), metric or imperial. */
  units: z.enum(UNIT_SYSTEMS).catch('aviation'),
  /** The aircraft type the player last flew. */
  aircraft: z.enum(AIRCRAFT_IDS).catch('c172s'),
  /** 'assisted': the stick commands rates and the aircraft holds attitude; 'realistic': raw surfaces. */
  handlingMode: z.enum(['assisted', 'realistic']).catch('assisted'),
  /** false: W pushes the nose down, S pulls it up. true: the other way round. */
  invertPitch: z.boolean().catch(false),
  /** Rebound keys: only the actions the player changed (see src/engine/input/bindings.ts). */
  keyBindings: z
    .unknown()
    .transform((value): KeyBindingOverrides => sanitizeOverrides(value))
    .catch({}),
  /** Frame-rate / quality / position readout in the HUD. */
  showDebug: z.boolean().catch(false),
});

export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

const envelopeSchema = z.object({
  version: z.number().int().nonnegative(),
  settings: z.record(z.string(), z.unknown()),
});

/** Upgrades a stored settings object from an older version to the current shape. */
function migrate(version: number, settings: Record<string, unknown>): Record<string, unknown> | null {
  if (version > SETTINGS_VERSION) {
    // Written by a newer build whose fields we cannot interpret safely.
    return null;
  }
  return settings;
}

/** Parses a raw localStorage value. Never throws: anything unreadable yields the defaults. */
export function parseStoredSettings(raw: string | null | undefined): Settings {
  if (!raw) {
    return DEFAULT_SETTINGS;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return DEFAULT_SETTINGS;
  }
  const envelope = envelopeSchema.safeParse(json);
  if (!envelope.success) {
    return DEFAULT_SETTINGS;
  }
  const migrated = migrate(envelope.data.version, envelope.data.settings);
  if (migrated === null) {
    return DEFAULT_SETTINGS;
  }
  const parsed = settingsSchema.safeParse(migrated);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export function serialiseSettings(settings: Settings): string {
  return JSON.stringify({ version: SETTINGS_VERSION, settings });
}

/** The slice of the Web Storage API this module needs (lets tests pass a fake). */
export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

function browserStorage(): SettingsStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export interface SettingsState extends Settings {
  /** False until `hydrateSettings` has loaded the saved values. */
  hydrated: boolean;
}

export const settingsStore = createStore<SettingsState>()(() => ({ ...DEFAULT_SETTINGS, hydrated: false }));

/** React hook: `const quality = useSettingsStore((s) => s.graphicsQuality)`. */
export function useSettingsStore<T>(selector: (state: SettingsState) => T): T {
  return useStore(settingsStore, selector);
}

function pickSettings(state: SettingsState): Settings {
  return settingsSchema.parse(state);
}

let persistTo: SettingsStorage | null = null;

function persist(): void {
  if (persistTo === null) {
    return;
  }
  try {
    persistTo.setItem(SETTINGS_STORAGE_KEY, serialiseSettings(pickSettings(settingsStore.getState())));
  } catch {
    // Storage is full or blocked; the setting still applies for this session.
  }
}

/** Changes one or more settings and saves them. */
export function updateSettings(patch: Partial<Settings>): void {
  settingsStore.setState(patch);
  persist();
}

/**
 * Loads saved settings into the store and starts persisting changes. Call once on the client
 * after mount; later calls are no-ops unless a different storage is passed (tests).
 */
export function hydrateSettings(storage: SettingsStorage | null = browserStorage()): void {
  if (settingsStore.getState().hydrated && storage === persistTo) {
    return;
  }
  persistTo = storage;
  let raw: string | null = null;
  try {
    raw = storage?.getItem(SETTINGS_STORAGE_KEY) ?? null;
  } catch {
    raw = null;
  }
  settingsStore.setState({ ...parseStoredSettings(raw), hydrated: true });
}
