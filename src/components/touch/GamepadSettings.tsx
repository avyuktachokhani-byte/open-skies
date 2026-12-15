'use client';

import { useStore } from 'zustand';
import { useTelemetry } from '@/components/hud/useTelemetry';
import { useEngine } from '@/components/shell/EngineContext';
import type { Engine } from '@/engine/Engine';
import type { GamepadInput } from '@/engine/input/gamepad';
import { GAMEPAD_LAYOUT, type PadReading } from '@/engine/input/gamepadMapping';
import { GamepadIcon } from './icons';
import styles from './gamepad.module.css';

/** The combined reading, rounded for display (re-renders only when a shown value changes). */
interface LiveReading {
  pitch: number;
  roll: number;
  yaw: number;
  throttleRate: number;
  pressed: string;
}

const ACTION_NAMES: Record<string, string> = {
  gear: 'gear',
  spoilers: 'spoilers',
  view: 'view',
  flapsDown: 'flaps down',
  flapsUp: 'flaps up',
  map: 'map',
  pause: 'pause',
};

function describePressed(reading: PadReading): string {
  const names = [...reading.held].map((action) => ACTION_NAMES[action] ?? action);
  if (reading.brake) {
    names.push('brakes');
  }
  if (reading.trim > 0) {
    names.push('trim nose up');
  } else if (reading.trim < 0) {
    names.push('trim nose down');
  }
  return names.join(', ');
}

function readLive(engine: Engine): LiveReading {
  const reading = engine.gamepad.current;
  const round = (value: number) => Math.round(value * 50) / 50;
  return {
    // What the aircraft gets: Invert pitch (Settings > Controls) applied.
    pitch: round(engine.gamepad.appliedPitch),
    roll: round(reading.roll),
    yaw: round(reading.yaw),
    throttleRate: round(reading.throttleRate),
    pressed: describePressed(reading),
  };
}

function sameLive(a: LiveReading | null, b: LiveReading): boolean {
  return (
    a !== null &&
    a.pitch === b.pitch &&
    a.roll === b.roll &&
    a.yaw === b.yaw &&
    a.throttleRate === b.throttleRate &&
    a.pressed === b.pressed
  );
}

/** A -1..1 value as a bar growing from the centre. */
function Meter({ label, value, testId }: { label: string; value: number; testId: string }) {
  const percent = Math.round(value * 100);
  return (
    <div className={styles.meter}>
      <span className={styles.meterLabel}>{label}</span>
      <span
        className={styles.meterTrack}
        role="meter"
        aria-label={label}
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={percent}
        data-testid={testId}
      >
        <span
          className={styles.meterFill}
          style={{
            left: value < 0 ? `${50 + value * 50}%` : '50%',
            width: `${Math.abs(value) * 50}%`,
          }}
        />
      </span>
      <span className={styles.meterValue}>{percent}</span>
    </div>
  );
}

function LiveTest({ engine }: { engine: Engine }) {
  const live = useTelemetry(engine, readLive, { hz: 15, equal: sameLive });
  if (live === null) {
    return null;
  }
  return (
    <div className={styles.live} data-testid="gamepad-live" aria-label="Controller test">
      <Meter label="Pitch (+ nose up)" value={live.pitch} testId="gamepad-live-pitch" />
      <Meter label="Roll (+ right)" value={live.roll} testId="gamepad-live-roll" />
      <Meter label="Rudder (+ right)" value={live.yaw} testId="gamepad-live-yaw" />
      <Meter label="Throttle (+ more)" value={live.throttleRate} testId="gamepad-live-throttle" />
      <p className={styles.pressed} data-testid="gamepad-live-pressed">
        {live.pressed === '' ? 'Press a button to see it here.' : `Pressed: ${live.pressed}`}
      </p>
    </div>
  );
}

function Pads({ gamepad }: { gamepad: GamepadInput }) {
  const status = useStore(gamepad.status);
  if (!status.supported) {
    return (
      <p className={styles.hint} data-testid="gamepad-unsupported">
        This browser does not support game controllers.
      </p>
    );
  }
  if (status.pads.length === 0) {
    return (
      <p className={styles.hint} data-testid="gamepad-none">
        No controller found. Connect one and press any of its buttons: browsers only report a controller
        after a button has been pressed while the page is open.
      </p>
    );
  }
  return (
    <ul className={styles.pads} data-testid="gamepad-pads">
      {status.pads.map((pad) => (
        <li key={`${pad.index}-${pad.id}`} className={styles.pad} data-testid="gamepad-pad" data-standard={pad.standard}>
          <GamepadIcon className={styles.padIcon} />
          <span className={styles.padName}>{pad.name}</span>
          <span className={styles.padNote}>
            {pad.standard ? 'Standard layout' : 'Unknown layout: only its main stick is used (pitch and roll)'}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Settings > Controls > Game controller: the connected controllers (updates as they are plugged
 * in and out), a live test of what the sticks and buttons do, and the layout. Menus pause the
 * flight, so moving the sticks here does not fly the aircraft.
 */
export function GamepadSettings() {
  const engine = useEngine();
  return (
    <section className={styles.section} aria-labelledby="gamepad-settings-title" data-testid="settings-gamepad">
      <h3 id="gamepad-settings-title" className={styles.title}>
        Game controller
      </h3>
      {engine === null ? null : <Pads gamepad={engine.gamepad} />}
      {engine === null ? null : <LiveTest engine={engine} />}
      <dl className={styles.layout} aria-label="Controller layout">
        {GAMEPAD_LAYOUT.map((row) => (
          <div key={row.control} className={styles.layoutRow}>
            <dt className={styles.layoutControl}>{row.control}</dt>
            <dd className={styles.layoutAction}>{row.action}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.hint}>
        Rudder is on the triggers (an analogue pedal for each foot); the right stick moves the throttle lever. Several
        controllers can be used at once.
      </p>
    </section>
  );
}
