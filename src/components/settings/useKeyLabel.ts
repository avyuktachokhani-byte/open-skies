'use client';

import { describeKey, resolveBindings, type InputAction } from '@/engine/input/bindings';
import { useSettingsStore } from '@/state/settingsStore';

/**
 * The current key (or keys) for an action as the player reads them, e.g. "C" or "Left Shift";
 * follows rebinding at once. Undefined when the action has no key.
 * @param all true: every key, joined with " / "; false: the first one.
 */
export function useKeyLabel(action: InputAction, all = false): string | undefined {
  const overrides = useSettingsStore((state) => state.keyBindings);
  const keys = resolveBindings(overrides)[action];
  if (keys.length === 0) {
    return undefined;
  }
  return all ? keys.map(describeKey).join(' / ') : describeKey(keys[0]);
}
