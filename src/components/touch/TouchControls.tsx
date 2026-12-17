'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MapIcon } from '@/components/search/icons';
import { useEngine } from '@/components/shell/EngineContext';
import { useTelemetry } from '@/components/hud/useTelemetry';
import { CameraIcon, CockpitIcon } from '@/components/ui/icons';
import type { Engine } from '@/engine/Engine';
import { isTypingTarget } from '@/engine/input/keyboard';
import { throttleDetent, type FlightModelParams } from '@/sim';
import { useFlightStore } from '@/state/flightStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { HoldButton, TapButton } from './ControlButtons';
import {
  BrakeIcon,
  FlapsDownIcon,
  FlapsUpIcon,
  GearIcon,
  ParkingBrakeIcon,
  RudderLeftIcon,
  RudderRightIcon,
  SpoilerIcon,
} from './icons';
import { Joystick } from './Joystick';
import { useKeyboardInset } from './keyboardInset';
import { ThrottleSlider } from './ThrottleSlider';
import { COARSE_POINTER_QUERY, touchControlsShown } from './visibility';
import styles from './touch.module.css';

function subscribeCoarse(onChange: () => void): () => void {
  const query = window.matchMedia(COARSE_POINTER_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function readCoarse(): boolean {
  return window.matchMedia(COARSE_POINTER_QUERY).matches;
}

function readCoarseOnServer(): boolean {
  return false;
}

function subscribeFocus(onChange: () => void): () => void {
  document.addEventListener('focusin', onChange);
  document.addEventListener('focusout', onChange);
  return () => {
    document.removeEventListener('focusin', onChange);
    document.removeEventListener('focusout', onChange);
  };
}

/** A text field has focus (on a phone: the on-screen keyboard is up). */
function readTyping(): boolean {
  return isTypingTarget(document.activeElement);
}

function readTypingOnServer(): boolean {
  return false;
}

/**
 * Whether the on-screen controls are on screen now (see ./visibility.ts for the rules).
 * Exported for the settings screen, which says whether they are in use on this device.
 */
export function useTouchControlsShown(): boolean {
  const choice = useSettingsStore((state) => state.touchControls);
  const coarsePointer = useSyncExternalStore(subscribeCoarse, readCoarse, readCoarseOnServer);
  const typing = useSyncExternalStore(subscribeFocus, readTyping, readTypingOnServer);
  const started = useUiStore((state) => state.started);
  const overlayOpen = useUiStore((state) => state.overlays.length > 0);
  const mapOpen = useFlightStore((state) => state.mapOpen);
  const teleportOpen = useFlightStore((state) => state.teleportOpen);
  return touchControlsShown({ choice, coarsePointer, started, overlayOpen, mapOpen, teleportOpen, typing });
}

/** True on a device whose main pointer is a finger. */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribeCoarse, readCoarse, readCoarseOnServer);
}

/** Lever positions and aircraft equipment the buttons show, sampled a few times a second. */
interface Levers {
  throttle: number;
  /** MIL detent of an afterburning type, else null. */
  throttleDetent: number | null;
  flapIndex: number;
  flapCount: number;
  flapLabel: string;
  gearRetractable: boolean;
  gearDown: boolean;
  hasSpoilers: boolean;
  /** Fighters: the spoiler control is the speedbrake. */
  speedbrake: boolean;
  spoilerOut: boolean;
  parkingBrake: boolean;
}

function readLevers(engine: Engine): Levers {
  const { controls } = engine;
  const spec = engine.flight.spec;
  const flapIndex = controls.flapIndex;
  return {
    throttle: Math.round(controls.throttle * 1000) / 1000,
    throttleDetent: throttleDetent(spec),
    flapIndex,
    flapCount: spec.flaps.length,
    flapLabel: spec.flaps[flapIndex]?.label ?? '',
    gearRetractable: spec.geometry.gearRetractable,
    gearDown: controls.gearDown,
    hasSpoilers: spec.hasSpoilers,
    speedbrake: (spec.model as FlightModelParams).fighter !== undefined,
    spoilerOut: controls.spoiler > 0.5,
    parkingBrake: controls.parkingBrake,
  };
}

function sameLevers(a: Levers | null, b: Levers): boolean {
  return (
    a !== null &&
    a.throttle === b.throttle &&
    a.throttleDetent === b.throttleDetent &&
    a.flapIndex === b.flapIndex &&
    a.flapCount === b.flapCount &&
    a.flapLabel === b.flapLabel &&
    a.gearRetractable === b.gearRetractable &&
    a.gearDown === b.gearDown &&
    a.hasSpoilers === b.hasSpoilers &&
    a.speedbrake === b.speedbrake &&
    a.spoilerOut === b.spoilerOut &&
    a.parkingBrake === b.parkingBrake
  );
}

/** CSS variables and the attribute the HUD and the other panels use to keep clear of the controls. */
const ROOT_ATTRIBUTE = 'data-touch-controls';
const ROOT_VARIABLES = ['--touch-height', '--touch-left-width', '--touch-right-width'] as const;

/**
 * The on-screen flight controls: throttle and buttons bottom left, the control stick with the
 * rudder buttons bottom right, above the attribution line. Every control is a separate pointer
 * target, so one finger can fly while another holds the throttle or a button.
 *
 * While shown it marks the game root with data-touch-controls="on" and publishes its size as
 * --touch-height (from the bottom of the screen to the top of the taller cluster) and
 * --touch-left-width / --touch-right-width, so the HUD, the minimap and panels lay themselves
 * out around it.
 */
export function TouchControls() {
  const engine = useEngine();
  const shown = useTouchControlsShown();
  // While typing the controls step aside for the phone's keyboard; panels need its height.
  useKeyboardInset();
  if (engine === null || !shown) {
    return null;
  }
  return <TouchControlsPanel engine={engine} />;
}

function TouchControlsPanel({ engine }: { engine: Engine }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const view = useFlightStore((state) => state.view);
  const mapOpen = useFlightStore((state) => state.mapOpen);
  const levers = useTelemetry(engine, readLevers, { hz: 15, equal: sameLevers }) ?? readLevers(engine);
  const [layoutReady, setLayoutReady] = useState(false);
  /** Which rudder buttons are held: both at once cancel out, like both pedals. */
  const rudder = useRef({ left: false, right: false });
  const holdRudder = (side: 'left' | 'right', held: boolean) => {
    rudder.current[side] = held;
    const { left, right } = rudder.current;
    engine.touch.setRudder(left === right ? 0 : right ? 1 : -1);
  };

  // Publish the clusters' size on the game root while shown.
  useEffect(() => {
    const root = rootRef.current;
    const left = leftRef.current;
    const right = rightRef.current;
    const gameRoot = root?.closest<HTMLElement>('[data-testid="game-root"]') ?? null;
    if (root === null || left === null || right === null || gameRoot === null) {
      return undefined;
    }
    const publish = () => {
      const height = window.innerHeight;
      const top = Math.min(left.getBoundingClientRect().top, right.getBoundingClientRect().top);
      gameRoot.style.setProperty('--touch-height', `${Math.ceil(height - top)}px`);
      gameRoot.style.setProperty('--touch-left-width', `${Math.ceil(left.getBoundingClientRect().right)}px`);
      gameRoot.style.setProperty(
        '--touch-right-width',
        `${Math.ceil(window.innerWidth - right.getBoundingClientRect().left)}px`,
      );
      setLayoutReady(true);
    };
    gameRoot.setAttribute(ROOT_ATTRIBUTE, 'on');
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(left);
    observer?.observe(right);
    observer?.observe(gameRoot);
    window.addEventListener('resize', publish);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', publish);
      gameRoot.removeAttribute(ROOT_ATTRIBUTE);
      for (const name of ROOT_VARIABLES) {
        gameRoot.style.removeProperty(name);
      }
    };
  }, []);

  // Hidden or gone: let go of everything the fingers held.
  useEffect(() => () => engine.touch.releaseAll(), [engine]);

  const cockpit = view === 'cockpit';
  const flapsMax = levers.flapIndex >= levers.flapCount - 1;
  const flapsMin = levers.flapIndex <= 0;

  return (
    <div
      ref={rootRef}
      className={styles.root}
      data-testid="touch-controls"
      data-ready={layoutReady}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div ref={leftRef} className={styles.left}>
        <ThrottleSlider engine={engine} throttle={levers.throttle} detent={levers.throttleDetent} />
        <div className={styles.buttons} role="group" aria-label="Aircraft controls">
          <TapButton
            label={`Flaps up one notch (now ${levers.flapLabel})`}
            caption="FLAPS"
            value="UP"
            icon={<FlapsUpIcon />}
            disabled={flapsMin}
            testId="touch-flaps-up"
            onPress={() => engine.performAction('flapsUp')}
          />
          <TapButton
            label={`Flaps down one notch (now ${levers.flapLabel})`}
            caption="FLAPS"
            value="DOWN"
            icon={<FlapsDownIcon />}
            disabled={flapsMax}
            testId="touch-flaps-down"
            onPress={() => engine.performAction('flapsDown')}
          />
          <TapButton
            label={
              levers.gearRetractable
                ? `Landing gear (now ${levers.gearDown ? 'down' : 'up'})`
                : 'Landing gear: fixed on this aircraft'
            }
            caption="GEAR"
            value={levers.gearRetractable ? (levers.gearDown ? 'DOWN' : 'UP') : 'FIXED'}
            icon={<GearIcon />}
            pressed={levers.gearRetractable ? levers.gearDown : undefined}
            disabled={!levers.gearRetractable}
            testId="touch-gear"
            onPress={() => engine.performAction('gear')}
          />
          {levers.hasSpoilers ? (
            <TapButton
              label={`${levers.speedbrake ? 'Speedbrake' : 'Spoilers'} (now ${levers.spoilerOut ? 'out' : 'in'})`}
              caption={levers.speedbrake ? 'SPD BRK' : 'SPLR'}
              value={levers.spoilerOut ? 'OUT' : 'IN'}
              icon={<SpoilerIcon />}
              pressed={levers.spoilerOut}
              testId="touch-spoilers"
              onPress={() => engine.performAction('spoilers')}
            />
          ) : null}
          <HoldButton
            label="Wheel brakes (hold)"
            caption="BRAKE"
            value="HOLD"
            icon={<BrakeIcon />}
            testId="touch-brakes"
            onHold={(held) => engine.touch.setBrake(held)}
          />
          <TapButton
            label={levers.parkingBrake ? 'Release the parking brake' : 'Set the parking brake'}
            caption="PARK"
            value={levers.parkingBrake ? 'SET' : 'OFF'}
            icon={<ParkingBrakeIcon />}
            pressed={levers.parkingBrake}
            testId="touch-parking-brake"
            onPress={() => engine.controls.toggleParkingBrake()}
          />
          <TapButton
            label={cockpit ? 'Switch to the outside view' : 'Switch to the cockpit view'}
            caption="VIEW"
            value={cockpit ? 'COCKPIT' : 'OUTSIDE'}
            icon={cockpit ? <CameraIcon /> : <CockpitIcon />}
            testId="touch-view"
            onPress={() => engine.performAction('view')}
          />
          <TapButton
            label={mapOpen ? 'Close the world map' : 'World map'}
            caption="MAP"
            icon={<MapIcon />}
            pressed={mapOpen}
            testId="touch-map"
            onPress={() => engine.performAction('map')}
          />
        </div>
      </div>
      <div ref={rightRef} className={styles.right}>
        <Joystick engine={engine} />
        <div className={styles.rudder} role="group" aria-label="Rudder">
          <HoldButton
            label="Rudder left (hold)"
            caption="RUDDER"
            icon={<RudderLeftIcon />}
            className={styles.rudderButton}
            testId="touch-rudder-left"
            onHold={(held) => holdRudder('left', held)}
          />
          <HoldButton
            label="Rudder right (hold)"
            caption="RUDDER"
            icon={<RudderRightIcon />}
            className={styles.rudderButton}
            testId="touch-rudder-right"
            onHold={(held) => holdRudder('right', held)}
          />
        </div>
      </div>
    </div>
  );
}
