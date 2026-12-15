'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Engine } from '@/engine/Engine';
import { detectWebGL, type WebGLSupport } from '@/lib/webgl';
import { hydrateSettings, settingsStore } from '@/state/settingsStore';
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

  useEffect(() => {
    hydrateSettings();
  }, []);

  // Publishes the attribution line's size as CSS variables (--credits-width / --credits-height)
  // so that in-flight UI can keep clear of it however many lines it wraps to.
  useEffect(() => {
    const root = rootRef.current;
    const credits = creditsRef.current;
    if (!root || !credits || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const publish = () => {
      root.style.setProperty('--credits-width', `${Math.ceil(credits.offsetWidth)}px`);
      root.style.setProperty('--credits-height', `${Math.ceil(credits.offsetHeight)}px`);
    };
    const observer = new ResizeObserver(publish);
    observer.observe(credits);
    publish();
    return () => observer.disconnect();
  }, [canBoot]);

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
      const { Engine: EngineClass } = await import('@/engine/Engine');
      abort.signal.throwIfAborted();
      const settings = settingsStore.getState();
      running = await EngineClass.create({
        container: viewport,
        creditContainer: credits,
        creditViewport: root,
        settings: {
          graphicsQuality: settings.graphicsQuality,
          aircraft: settings.aircraft,
          handlingMode: settings.handlingMode,
          invertPitch: settings.invertPitch,
          keyBindings: settings.keyBindings,
        },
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

  // Settings changed while flying (settings screen, debug key) reach the engine at once.
  useEffect(() => {
    if (engine === null) {
      return undefined;
    }
    return settingsStore.subscribe((state, previous) => {
      engine.applySettings({
        graphicsQuality: state.graphicsQuality !== previous.graphicsQuality ? state.graphicsQuality : undefined,
        aircraft: state.aircraft !== previous.aircraft ? state.aircraft : undefined,
        handlingMode: state.handlingMode !== previous.handlingMode ? state.handlingMode : undefined,
        invertPitch: state.invertPitch !== previous.invertPitch ? state.invertPitch : undefined,
        keyBindings: state.keyBindings !== previous.keyBindings ? state.keyBindings : undefined,
      });
    });
  }, [engine]);

  // Invert pitch also flips the controller sticks and the on-screen stick. The engine's
  // applySettings passes it to the keyboard only, so it is set on those two devices here, at boot
  // and on every change.
  useEffect(() => {
    if (engine === null) {
      return undefined;
    }
    const apply = (invert: boolean) => {
      engine.gamepad.setInvertPitch(invert);
      engine.touch.setInvertPitch(invert);
    };
    apply(settingsStore.getState().invertPitch);
    return settingsStore.subscribe((state, previous) => {
      if (state.invertPitch !== previous.invertPitch) {
        apply(state.invertPitch);
      }
    });
  }, [engine]);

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
