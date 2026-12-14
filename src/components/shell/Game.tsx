'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Engine } from '@/engine/Engine';
import { detectWebGL, type WebGLSupport } from '@/lib/webgl';
import { hydrateSettings, settingsStore, useSettingsStore } from '@/state/settingsStore';
import { useWorldStore, worldStore } from '@/state/worldStore';
import { EngineContext } from './EngineContext';
import { FatalError } from './FatalError';
import { GameErrorBoundary } from './GameErrorBoundary';
import { LoadingOverlay } from './LoadingOverlay';
import { SceneryBanner } from './SceneryBanner';
import { WebGLUnavailable } from './WebGLUnavailable';
import styles from './shell.module.css';

let cachedSupport: WebGLSupport | null = null;

function readWebGLSupport(): WebGLSupport {
  cachedSupport ??= detectWebGL();
  return cachedSupport;
}

function readWebGLSupportOnServer(): null {
  return null;
}

function subscribeToNothing(): () => void {
  return () => {};
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface GameProps {
  /** In-flight UI (HUD, menus, touch controls). Rendered once the engine is running; use `useEngine()` inside. */
  children?: ReactNode;
}

/**
 * The game shell: checks WebGL, boots the engine into a full-viewport canvas, and owns the
 * loading screen, the scenery banner, fatal-error handling and retry.
 */
export function Game({ children }: GameProps) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    cachedSupport = null;
    setAttempt((value) => value + 1);
  }, []);

  return (
    <GameErrorBoundary key={attempt} onRetry={retry}>
      <GameSession onRetry={retry}>{children}</GameSession>
    </GameErrorBoundary>
  );
}

interface GameSessionProps {
  onRetry: () => void;
  children?: ReactNode;
}

function GameSession({ onRetry, children }: GameSessionProps) {
  // null on the server and during hydration; the real answer on the client.
  const support = useSyncExternalStore(subscribeToNothing, readWebGLSupport, readWebGLSupportOnServer);
  const canBoot = support?.available === true;

  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const creditsRef = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const fatalError = useWorldStore((state) => state.fatalError);
  const graphicsQuality = useSettingsStore((state) => state.graphicsQuality);

  useEffect(() => {
    hydrateSettings();
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    const viewport = viewportRef.current;
    const credits = creditsRef.current;
    if (!canBoot || !root || !viewport || !credits) {
      return;
    }

    const abort = new AbortController();
    let running: Engine | null = null;
    worldStore.setState({ stage: 'engine', progress: 0.1, fatalError: null });

    const boot = async () => {
      // Cesium must never be imported during server rendering, so the engine and everything
      // that touches it are loaded here, in the browser, as a separate chunk.
      const [{ Engine: EngineClass }, { registerGameSystems }] = await Promise.all([
        import('@/engine/Engine'),
        import('./systems'),
      ]);
      abort.signal.throwIfAborted();
      running = await EngineClass.create({
        container: viewport,
        creditContainer: credits,
        creditViewport: root,
        quality: settingsStore.getState().graphicsQuality,
        setup: registerGameSystems,
        signal: abort.signal,
      });
      setEngine(running);
    };

    boot().catch((error: unknown) => {
      if (abort.signal.aborted) {
        return;
      }
      console.error('Open Skies could not start.', error);
      setBootError(`The 3D world could not be started (${describeError(error)}).`);
    });

    return () => {
      abort.abort();
      running?.dispose();
    };
  }, [canBoot]);

  useEffect(() => {
    engine?.world.quality.setChoice(graphicsQuality);
  }, [engine, graphicsQuality]);

  if (support !== null && !support.available) {
    return <WebGLUnavailable onRetry={onRetry} />;
  }

  const error = bootError ?? fatalError;

  return (
    <div ref={rootRef} className={styles.root} data-testid="game-root">
      <div ref={viewportRef} className={styles.viewport} />
      <EngineContext value={engine}>
        {engine !== null && error === null ? children : null}
        <SceneryBanner />
      </EngineContext>
      {error === null ? <LoadingOverlay /> : null}
      <div ref={creditsRef} className={styles.credits} data-testid="credits" />
      {error !== null ? <FatalError message={error} onRetry={onRetry} /> : null}
    </div>
  );
}
