'use client';

import { createContext, useContext } from 'react';
import type { Engine } from '@/engine/Engine';

/** The running Engine, or null while it is booting or after it failed. */
export const EngineContext = createContext<Engine | null>(null);

/**
 * The running Engine for components rendered inside <Game>. Returns null until the engine has
 * started. UI components should read low-frequency state from the zustand stores and use this
 * only to issue commands or to read high-frequency telemetry inside a requestAnimationFrame hook.
 */
export function useEngine(): Engine | null {
  return useContext(EngineContext);
}
