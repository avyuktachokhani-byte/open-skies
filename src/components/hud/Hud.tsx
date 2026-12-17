'use client';

import { useKeyLabel } from '@/components/settings/useKeyLabel';
import { useEngine } from '@/components/shell/EngineContext';
import { DangerIcon, WarningIcon } from '@/components/ui/icons';
import { useKeyboardHints } from '@/components/ui/useKeyboardHints';
import type { Engine } from '@/engine/Engine';
import { APPROACH_AGL_M, describeApproach } from '@/lib/approach';
import { formatAltitude, type UnitSystem } from '@/lib/units';
import { useEnvironmentStore } from '@/state/environmentStore';
import { useFlightStore } from '@/state/flightStore';
import { useMultiplayerStore } from '@/state/multiplayerStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { useWorldStore } from '@/state/worldStore';
import { buildHudModel, sameHudModel, type HudFlag, type HudModel } from './hudModel';
import { HUD_SLOTS } from './slots';
import { useBannerClearance } from './useBannerClearance';
import { useTelemetry } from './useTelemetry';
import styles from './hud.module.css';

/**
 * The flight HUD: indicated airspeed with ground speed (and Mach on jets; load factor and angle
 * of attack on fighters), altitude above mean sea level and above the ground, heading, vertical
 * speed, throttle (with the MIL detent and the afterburner on fighters), flaps, gear, brakes and
 * spoilers / speedbrake, all in the player's units; stall, over-g, overspeed and ground-proximity warnings (red
 * octagon for danger, amber triangle for caution, always with words); the current place name
 * (slot, see ./slots.ts); pause, spawn and crash overlays; an optional debug readout.
 *
 * Telemetry is sampled about twelve times a second through `useTelemetry`; React never sees the
 * per-frame values. Everything is laid out clear of the attribution line (bottom left,
 * --credits-height) and of the toolbar (top right). Hidden while the main menu is open.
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
  const overlayOpen = useUiStore((state) => state.overlays.length > 0);
  const mainMenuOpen = useUiStore((state) => state.overlays.some((overlay) => overlay.kind === 'main-menu'));
  const destination = useUiStore((state) => state.destination);
  const environmentPanelOpen = useEnvironmentStore((state) => state.panelOpen);
  const roomPanelOpen = useMultiplayerStore((state) => state.panelOpen);
  const pauseKey = useKeyLabel('pause');
  const keyHints = useKeyboardHints();
  useBannerClearance();

  const model = useTelemetry(
    engine,
    (running) => buildHudModel(running.telemetry, running.flight.spec, units, spawn.estimated),
    { hz: 12, equal: sameHudModel },
  );

  if (engine === null || mainMenuOpen) {
    return null;
  }
  const flying = spawn.phase === 'ready' && model !== null;
  const PlaceName = HUD_SLOTS.PlaceName;

  return (
    <div
      className={styles.hud}
      data-testid="hud"
      data-view={view}
      data-aircraft={aircraftId}
      // The fighters' airspeed card is two rows taller (G, alpha); narrow layouts move the place name under it.
      data-speed-card={flying && model.gLoad !== null ? 'tall' : undefined}
      // The right-hand panel that is open (the altitude readout moves aside for it; hud.module.css).
      data-right-panel={overlayOpen ? undefined : environmentPanelOpen ? 'environment' : roomPanelOpen ? 'rooms' : undefined}
    >
      {flying ? <Readouts model={model} /> : null}
      {flying && PlaceName !== null ? (
        <div className={styles.placeSlot} aria-label="Current place">
          <PlaceName />
        </div>
      ) : null}
      {flying && model.warnings.length > 0 && crash === null ? <Warnings model={model} /> : null}
      {paused && crash === null && !overlayOpen ? (
        <div className={styles.paused} data-testid="hud-paused" role="status">
          <PauseGlyph />
          <span>Paused</span>
          {pauseKey !== undefined && keyHints ? <span className={styles.pausedHint}>{pauseKey} to resume</span> : null}
        </div>
      ) : null}
      {spawn.phase === 'loading' && crash === null ? (
        <SpawnOverlay progress={spawn.progress} destination={destination} units={units} />
      ) : null}
      {crash !== null ? <CrashOverlay reason={crash} units={units} /> : null}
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
        <span className={styles.secondary} data-testid="hud-gs">
          {model.groundSpeed}
        </span>
        {model.mach !== null ? (
          <span className={styles.secondary} data-testid="hud-mach">
            {model.mach}
          </span>
        ) : null}
        {model.gLoad !== null ? (
          <span className={styles.secondary} data-testid="hud-g">
            {model.gLoad}
          </span>
        ) : null}
        {model.aoa !== null ? (
          <span className={styles.secondary} data-testid="hud-aoa">
            {model.aoa}
          </span>
        ) : null}
      </section>

      <section className={`${styles.panel} ${styles.heading}`} aria-label="Heading" data-testid="hud-heading">
        <span className={styles.label}>HDG</span>
        <span className={styles.headingValue} data-testid="hud-hdg">
          {model.heading}°
        </span>
      </section>

      <section className={`${styles.panel} ${styles.altitude}`} aria-label="Altitude" data-testid="hud-altitude">
        <span className={styles.label}>ALT MSL</span>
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
            {model.throttleDetentPercent !== null ? (
              <span className={styles.throttleAb} style={{ left: `${model.throttleDetentPercent}%` }} />
            ) : null}
          </span>
          <span className={styles.systemValue} data-testid="hud-throttle-value">
            {model.throttle}
          </span>
        </div>
        {model.afterburner === 'lit' || model.afterburner === 'lighting' ? (
          <div className={styles.system} data-testid="hud-ab" data-state={model.afterburner}>
            <span className={`${styles.systemValue} ${toneClass(model.afterburner === 'lit' ? 'warn' : 'dim')}`}>
              {model.afterburner === 'lit' ? 'AB' : 'AB…'}
            </span>
          </div>
        ) : null}
        {model.chute ? (
          <div className={styles.system} data-testid="hud-chute">
            <span className={`${styles.systemValue} ${toneClass('warn')}`}>CHUTE</span>
          </div>
        ) : null}
        <SystemFlag label="FLAPS" flag={model.flaps} testId="hud-flaps" />
        <SystemFlag label="GEAR" flag={model.gear} testId="hud-gear" />
        <SystemFlag label="BRAKES" flag={model.brakes} testId="hud-brakes" />
        {model.spoilers !== null ? <SystemFlag label={model.spoilerLabel} flag={model.spoilers} testId="hud-spoilers" /> : null}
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
          className={`${styles.warning} ${warning.tone === 'danger' ? styles.warningDanger : styles.warningCaution}`}
          data-testid={`hud-warning-${warning.id}`}
          data-tone={warning.tone}
        >
          {warning.tone === 'danger' ? <DangerIcon className={styles.glyph} /> : <WarningIcon className={styles.glyph} />}
          {warning.text}
        </span>
      ))}
    </div>
  );
}

function SpawnOverlay({ progress, destination, units }: { progress: number; destination: string | null; units: UnitSystem }) {
  const percent = Math.round(progress * 100);
  // A landmark's suggested view can set its own start distance and height (src/lib/approach.ts).
  const placed = useUiStore((state) => state.destinationApproach);
  const approach = describeApproach(units, placed === null ? {} : { suggestedDistanceM: placed.distanceM, suggestedAglM: placed.aglM });
  return (
    <div className={styles.centreCard} data-testid="spawn-overlay" role="status">
      <span className={styles.cardTitle} data-testid="spawn-title">
        {destination === null ? 'Loading the ground' : `Flying to ${destination}`}
      </span>
      <span className={styles.cardText}>
        {destination === null
          ? 'The aircraft is released once the terrain around it has arrived.'
          : `Loading the terrain there. You start ${approach.distance} out, ${approach.height} above the ground, heading for it.`}
      </span>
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

function CrashOverlay({ reason, units }: { reason: string; units: UnitSystem }) {
  return (
    <div className={styles.crash} data-testid="crash-overlay" data-reason={reason} role="alert">
      <div className={styles.crashCard}>
        <span className={styles.crashTitle}>Crashed</span>
        <span className={styles.cardText}>{CRASH_TEXT[reason] ?? 'The aircraft crashed.'}</span>
        <span className={styles.cardText}>
          {/* The engine respawns at its DEFAULT_SPAWN_AGL_M, kept equal to APPROACH_AGL_M (tests/unit/ui/approach.test.ts). */}
          Back in the air in a moment, {formatAltitude(APPROACH_AGL_M, units).replace(' ', '\u00a0')} above the same place.
        </span>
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

function PauseGlyph() {
  return (
    <svg className={styles.glyph} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M8 5v14M16 5v14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
