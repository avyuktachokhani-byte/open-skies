'use client';

import { useEngine } from '@/components/shell/EngineContext';
import type { Engine } from '@/engine/Engine';
import { useFlightStore } from '@/state/flightStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useWorldStore } from '@/state/worldStore';
import { buildHudModel, sameHudModel, type HudFlag, type HudModel } from './hudModel';
import { useTelemetry } from './useTelemetry';
import styles from './hud.module.css';

/**
 * The flight HUD (v1): airspeed, altitude (MSL and above ground), heading, vertical speed,
 * throttle, flaps, gear, brakes and spoilers; stall, overspeed and ground-proximity warnings;
 * pause, spawn and crash overlays; an optional debug readout (F3 or `).
 *
 * Telemetry is sampled about ten times a second through `useTelemetry`; React never sees the
 * per-frame values. Everything is laid out clear of the attribution line (bottom left).
 */
export function Hud() {
  const engine = useEngine();
  const units = useSettingsStore((state) => state.units);
  const showDebug = useSettingsStore((state) => state.showDebug);
  const paused = useFlightStore((state) => state.paused);
  const spawn = useFlightStore((state) => state.spawn);
  const crash = useFlightStore((state) => state.crash);
  const view = useFlightStore((state) => state.view);
  const aircraftId = useFlightStore((state) => state.aircraftId);

  const model = useTelemetry(
    engine,
    (running) => buildHudModel(running.telemetry, running.flight.spec, units, spawn.estimated),
    { hz: 12, equal: sameHudModel },
  );

  if (engine === null) {
    return null;
  }
  const flying = spawn.phase === 'ready' && model !== null;

  return (
    <div className={styles.hud} data-testid="hud" data-view={view} data-aircraft={aircraftId}>
      {flying ? <Readouts model={model} /> : null}
      {flying && model.warnings.length > 0 && crash === null ? <Warnings model={model} /> : null}
      {paused && crash === null ? (
        <div className={styles.paused} data-testid="hud-paused" role="status">
          <PauseGlyph />
          <span>Paused</span>
          <span className={styles.pausedHint}>P to resume</span>
        </div>
      ) : null}
      {spawn.phase === 'loading' && crash === null ? <SpawnOverlay progress={spawn.progress} /> : null}
      {crash !== null ? <CrashOverlay reason={crash} /> : null}
      {showDebug ? <DebugReadout engine={engine} /> : null}
    </div>
  );
}

const TONE_CLASS: Record<HudFlag['tone'], string | undefined> = {
  normal: styles.toneNormal,
  dim: styles.toneDim,
  good: styles.toneGood,
  warn: styles.toneWarn,
  danger: styles.toneDanger,
};

function toneClass(tone: HudFlag['tone']): string {
  return TONE_CLASS[tone] ?? '';
}

function Readouts({ model }: { model: HudModel }) {
  return (
    <>
      <section className={`${styles.panel} ${styles.speed}`} aria-label="Airspeed" data-testid="hud-speed">
        <span className={styles.label}>IAS</span>
        <span className={styles.bigValue} data-testid="hud-ias">
          {model.speed}
          <span className={styles.unit}>{model.speedUnit}</span>
        </span>
        <span className={styles.secondary} data-testid="hud-speed-secondary">
          {model.speedSecondary}
        </span>
      </section>

      <section className={`${styles.panel} ${styles.heading}`} aria-label="Heading" data-testid="hud-heading">
        <span className={styles.label}>HDG</span>
        <span className={styles.headingValue} data-testid="hud-hdg">
          {model.heading}°
        </span>
      </section>

      <section className={`${styles.panel} ${styles.altitude}`} aria-label="Altitude" data-testid="hud-altitude">
        <span className={styles.label}>ALT</span>
        <span className={styles.bigValue} data-testid="hud-alt">
          {model.altitude}
          <span className={styles.unit}>{model.altitudeUnit}</span>
        </span>
        <span className={styles.secondary} data-testid="hud-agl">
          {model.agl}
        </span>
        <span className={`${styles.secondary} ${toneClass(model.verticalSpeedTone)}`} data-testid="hud-vs">
          VS {model.verticalSpeed}
        </span>
      </section>

      <section className={`${styles.panel} ${styles.systems}`} aria-label="Aircraft systems" data-testid="hud-systems">
        <div className={styles.system} data-testid="hud-throttle">
          <span className={styles.label}>THR</span>
          <span className={styles.throttleTrack} aria-hidden="true">
            <span className={styles.throttleFill} style={{ transform: `scaleX(${model.throttlePercent / 100})` }} />
          </span>
          <span className={styles.systemValue}>{model.throttle}</span>
        </div>
        <SystemFlag label="FLAPS" flag={model.flaps} testId="hud-flaps" />
        <SystemFlag label="GEAR" flag={model.gear} testId="hud-gear" />
        <SystemFlag label="BRAKES" flag={model.brakes} testId="hud-brakes" />
        {model.spoilers !== null ? <SystemFlag label="SPLR" flag={model.spoilers} testId="hud-spoilers" /> : null}
      </section>
    </>
  );
}

function SystemFlag({ label, flag, testId }: { label: string; flag: HudFlag; testId: string }) {
  return (
    <div className={styles.system} data-testid={testId} data-tone={flag.tone}>
      <span className={styles.label}>{label}</span>
      <span className={`${styles.systemValue} ${toneClass(flag.tone)}`}>{flag.text}</span>
    </div>
  );
}

function Warnings({ model }: { model: HudModel }) {
  return (
    <div className={styles.warnings} role="alert" data-testid="hud-warnings">
      {model.warnings.map((warning) => (
        <span
          key={warning.id}
          className={`${styles.warning} ${toneClass(warning.tone)}`}
          data-testid={`hud-warning-${warning.id}`}
        >
          <WarningGlyph />
          {warning.text}
        </span>
      ))}
    </div>
  );
}

function SpawnOverlay({ progress }: { progress: number }) {
  const percent = Math.round(progress * 100);
  return (
    <div className={styles.centreCard} data-testid="spawn-overlay" role="status">
      <span className={styles.cardTitle}>Loading the ground</span>
      <span className={styles.cardText}>The aircraft is released once the terrain around it has arrived.</span>
      <span
        className={styles.progressTrack}
        role="progressbar"
        aria-label="Ground data loaded"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span className={styles.progressFill} style={{ transform: `scaleX(${progress})` }} />
      </span>
    </div>
  );
}

const CRASH_TEXT: Record<string, string> = {
  terrain: 'The aircraft hit the ground.',
  obstacle: 'The aircraft hit an obstacle.',
  'hard-landing': 'The landing was too hard for the landing gear.',
  structure: 'The airframe touched the ground.',
  water: 'The aircraft went into the water.',
  overstress: 'The airframe was overstressed.',
};

function CrashOverlay({ reason }: { reason: string }) {
  return (
    <div className={styles.crash} data-testid="crash-overlay" data-reason={reason} role="alert">
      <div className={styles.crashCard}>
        <span className={styles.crashTitle}>Crashed</span>
        <span className={styles.cardText}>{CRASH_TEXT[reason] ?? 'The aircraft crashed.'}</span>
        <span className={styles.cardText}>Back in the air in a moment, 600 m above the same place.</span>
      </div>
    </div>
  );
}

interface DebugValues {
  fps: string;
  frame: string;
  quality: string;
  position: string;
  sim: string;
}

function sameDebug(a: DebugValues | null, b: DebugValues): boolean {
  return (
    a !== null &&
    a.fps === b.fps &&
    a.frame === b.frame &&
    a.quality === b.quality &&
    a.position === b.position &&
    a.sim === b.sim
  );
}

function DebugReadout({ engine }: { engine: Engine }) {
  const quality = useWorldStore((state) => state.quality);
  const mode = useWorldStore((state) => state.mode);
  const values = useTelemetry(
    engine,
    (running): DebugValues => {
      const { stats, telemetry } = running;
      const settings = running.world.quality.settings;
      const level = quality.autoLevel === null ? '' : ` (notch ${quality.autoLevel})`;
      return {
        fps: `${stats.fps.toFixed(1)} fps`,
        frame: `${stats.frameMs.toFixed(1)} ms frame · ${stats.busyMs.toFixed(1)} ms busy`,
        quality: `${quality.choice}${level} · ${settings.shadows ? 'shadows' : 'no shadows'} · ${mode ?? '-'}`,
        position: `${telemetry.latDeg.toFixed(5)}, ${telemetry.lonDeg.toFixed(5)} · ${telemetry.altEllipsoidM.toFixed(0)} m ell.`,
        sim: `t ${telemetry.flightTimeS.toFixed(1)} s · ${running.flight.spec.short} · ${running.flight.handlingMode}`,
      };
    },
    { hz: 4, equal: sameDebug },
  );
  if (values === null) {
    return null;
  }
  return (
    <div className={styles.debug} data-testid="debug-readout" aria-label="Debug readout">
      <span data-testid="debug-fps">{values.fps}</span>
      <span>{values.frame}</span>
      <span>{values.quality}</span>
      <span>{values.position}</span>
      <span>{values.sim}</span>
    </div>
  );
}

function WarningGlyph() {
  return (
    <svg className={styles.glyph} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 3 2 21h20L12 3Zm0 6v6m0 2.5v.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PauseGlyph() {
  return (
    <svg className={styles.glyph} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M8 5v14M16 5v14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
