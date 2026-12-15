'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { LandmarkThumbnail } from '@/components/landmarks/LandmarksMenu';
import { useClientGazetteer } from '@/components/search/clientGazetteer';
import { MinusIcon, PlusIcon } from '@/components/search/icons';
import { useEngine } from '@/components/shell/EngineContext';
import { placeFromLandmark, flyToPlace } from '@/components/teleport/flyTo';
import { Button, useKeyboardHints } from '@/components/ui';
import { CloseIcon, LocateIcon, PlaneIcon } from '@/components/ui/icons';
import { GAZETTEER_CREDITS } from '@/data/gazetteer/credits';
import { LANDMARKS, type Landmark } from '@/data/landmarks';
import { isTypingTarget } from '@/engine/input/keyboard';
import { describeApproach } from '@/lib/approach';
import { greatCircleDistance } from '@/lib/geo/geodesic';
import { formatDistance, type UnitSystem } from '@/lib/units';
import { flightStore } from '@/state/flightStore';
import { useSettingsStore } from '@/state/settingsStore';
import { drawMap, MAP_FONT, scaleBar, type ScreenBox } from './drawMap';
import { currentFriends, type MapFriend } from './friends';
import { useWorldMapData } from './mapData';
import { layoutMarkers, type MarkerInput, type MarkerPlacement } from './markerLayout';
import { nearbyPlaces } from './nearbyPlaces';
import {
  clampView,
  metresPerPixel,
  niceLength,
  panBy,
  scaleForGroundDistance,
  scaleToZoom,
  toWorld,
  xToLon,
  yToLat,
  zoomAt,
  zoomToScale,
  type MapView,
} from './projection';
import { useCanvasSize, useTicker } from './useMapCanvas';
import styles from './map.module.css';

/** Ground metres per CSS pixel when the map opens (about 1,000 km across a laptop screen). */
const OPENING_METRES_PER_PX = 1_000;
const MAX_ZOOM = 13;
/** Gazetteer place labels appear from this zoom on (Natural Earth's major cities before). */
const PLACES_FROM_ZOOM = 5.5;
/** Landmark names show next to their markers from this zoom on. */
const LANDMARK_LABELS_FROM_ZOOM = 4.5;
const PLAYER_ID = 'player';

interface PlayerMark {
  latDeg: number;
  lonDeg: number;
  headingDeg: number;
}

const UNIT_METRES: Record<UnitSystem, { metres: number; label: string }> = {
  aviation: { metres: 1852, label: 'nm' },
  metric: { metres: 1000, label: 'km' },
  imperial: { metres: 1609.344, label: 'mi' },
};

function minScaleFor(width: number): number {
  // Zoomed right out the world is about as wide as the map.
  return Math.max(zoomToScale(0.5), width / 1.4);
}

const labelWidths = new Map<string, number>();
let measureContext: CanvasRenderingContext2D | null = null;

/** Width of a marker label (map.module.css .markerLabel: 600 12px), pixels. */
function measureLabel(text: string): number {
  const known = labelWidths.get(text);
  if (known !== undefined) {
    return known;
  }
  measureContext ??= document.createElement('canvas').getContext('2d');
  let width = text.length * 7;
  if (measureContext !== null) {
    measureContext.font = `600 12px ${MAP_FONT}`;
    width = Math.ceil(measureContext.measureText(text).width);
  }
  labelWidths.set(text, width);
  return width;
}

/** The areas of `elements` on the map surface, plus the attribution line along the bottom. */
function coveredAreas(surface: HTMLElement, elements: readonly (HTMLElement | null)[]): ScreenBox[] {
  const origin = surface.getBoundingClientRect();
  const boxes: ScreenBox[] = [];
  for (const element of elements) {
    if (element !== null) {
      const rect = element.getBoundingClientRect();
      boxes.push({ x0: rect.left - origin.left - 4, y0: rect.top - origin.top - 4, x1: rect.right - origin.left + 4, y1: rect.bottom - origin.top + 4 });
    }
  }
  const credits = Number.parseFloat(getComputedStyle(surface).getPropertyValue('--credits-height')) || 0;
  boxes.push({ x0: 0, y0: origin.height - credits - 4, x1: origin.width, y1: origin.height });
  return boxes;
}

/**
 * The full-screen world map (M key, toolbar): drawn by us on a canvas from Natural Earth, with
 * our gazetteer's places, the player (position and heading), friends and the 50 landmarks. Drag
 * or arrow keys pan, the wheel, pinch, double-click and the +/- buttons zoom. Tapping a landmark
 * asks "Fly there?". The flight goes on while the map is open; Escape or M closes it.
 */
export function WorldMap() {
  const engine = useEngine();
  const keyHints = useKeyboardHints();
  const units = useSettingsStore((state) => state.units);
  const { status, map, retry } = useWorldMapData();
  const { gazetteer } = useClientGazetteer();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const size = useCanvasSize(canvasRef);
  /** Centre and scale; its width and height are refreshed from the canvas when used. */
  const [camera, setCamera] = useState<MapView | null>(null);
  const [follow, setFollow] = useState(true);
  const [player, setPlayer] = useState<PlayerMark | null>(null);
  const [friends, setFriends] = useState<MapFriend[]>([]);
  const [confirm, setConfirm] = useState<Landmark | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);

  const view = useMemo(
    () => (camera === null || size === null ? null : clampView({ ...camera, width: size.width, height: size.height })),
    [camera, size],
  );

  /** Applies a pan or zoom to the view as it is on screen now. */
  const change = useCallback(
    (op: (current: MapView) => MapView) => {
      if (size === null) {
        return;
      }
      setCamera((current) => (current === null ? current : op(clampView({ ...current, width: size.width, height: size.height }))));
    },
    [size],
  );

  const close = useCallback(() => flightStore.setState({ mapOpen: false }), []);

  // Player and friends, ten times a second. The first view is centred on the player, and the
  // view follows the player until the map is dragged.
  useTicker(() => {
    if (engine === null) {
      return;
    }
    const t = engine.telemetry;
    if (!Number.isFinite(t.latDeg) || !Number.isFinite(t.lonDeg)) {
      return;
    }
    const movedSince =
      player === null ||
      Math.abs(player.latDeg - t.latDeg) >= 1e-5 ||
      Math.abs(player.lonDeg - t.lonDeg) >= 1e-5 ||
      Math.abs(player.headingDeg - t.headingDeg) >= 0.5;
    if (movedSince) {
      setPlayer({ latDeg: t.latDeg, lonDeg: t.lonDeg, headingDeg: t.headingDeg });
    }
    if (size !== null) {
      const world = toWorld(t.latDeg, t.lonDeg);
      setCamera((current) => {
        if (current === null) {
          const scale = scaleForGroundDistance(t.latDeg, OPENING_METRES_PER_PX, 1);
          return { cx: world.x, cy: world.y, scale: Math.max(minScaleFor(size.width), scale), rotationRad: 0, width: size.width, height: size.height };
        }
        return follow && movedSince ? { ...current, cx: world.x, cy: world.y } : current;
      });
    }
    const next = currentFriends();
    setFriends((previous) => (previous.length === 0 && next.length === 0 ? previous : next));
  }, 10);

  // Labels: gazetteer places in view, when zoomed in enough.
  const zoom = view === null ? 0 : scaleToZoom(view.scale);
  const placeKey = view === null || zoom < PLACES_FROM_ZOOM ? null : `${view.cx.toFixed(3)},${view.cy.toFixed(3)},${zoom.toFixed(1)}`;
  const places = useMemo(() => {
    if (placeKey === null || view === null || gazetteer === null) {
      return [];
    }
    const centre = { latDeg: yToLat(view.cy), lonDeg: xToLon(view.cx) };
    const radiusM = (metresPerPixel(view) * Math.hypot(view.width, view.height)) / 2;
    return nearbyPlaces(gazetteer, centre, radiusM, 400);
    // The key stands for the view; recomputing on every pixel of a drag is not needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey, gazetteer]);

  // Markers and which of their labels fit (landmark names only when zoomed in enough).
  const showLabels = zoom >= LANDMARK_LABELS_FROM_ZOOM;
  const layout = useMemo(() => {
    if (view === null) {
      return null;
    }
    const markers: MarkerInput[] = LANDMARKS.map((landmark) => ({
      id: landmark.id,
      latDeg: landmark.latDeg,
      lonDeg: landmark.lonDeg,
      label: showLabels || confirm?.id === landmark.id ? landmark.name : undefined,
      priority: confirm?.id === landmark.id ? 3 : 1,
      radiusPx: 9,
    }));
    for (const friend of friends) {
      markers.push({ id: `friend:${friend.id}`, latDeg: friend.latDeg, lonDeg: friend.lonDeg, label: friend.name, priority: 2, radiusPx: 10 });
    }
    if (player !== null) {
      markers.push({ id: PLAYER_ID, latDeg: player.latDeg, lonDeg: player.lonDeg, priority: 4, radiusPx: 15 });
    }
    return layoutMarkers(view, markers, measureLabel);
  }, [view, friends, player, confirm, showLabels]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    const surface = surfaceRef.current;
    if (!ctx || surface === null || view === null || size === null) {
      return;
    }
    const reserved = [...(layout?.boxes ?? []), ...coveredAreas(surface, [controlsRef.current, footerRef.current])];
    drawMap(ctx, view, map, { style: 'world', dpr: size.dpr, places, reserved });
  }, [view, map, places, size, layout]);

  // Escape closes the confirmation, then the map; it never reaches the pause-menu shortcut.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat || isTypingTarget(event.target)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (confirm !== null) {
        setConfirm(null);
      } else {
        close();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [confirm, close]);

  // Focus the map so the arrow keys pan at once; give focus back on close.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    surfaceRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous?.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  // The wheel needs a non-passive listener to keep the page from scrolling or zooming.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (surface === null) {
      return undefined;
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = surface.getBoundingClientRect();
      const factor = Math.exp(-Math.max(-300, Math.min(300, event.deltaY)) * 0.002);
      change((current) => zoomAt(current, factor, event.clientX - rect.left, event.clientY - rect.top, minScaleFor(current.width), zoomToScale(MAX_ZOOM)));
    };
    surface.addEventListener('wheel', onWheel, { passive: false });
    return () => surface.removeEventListener('wheel', onWheel);
  }, [change]);

  const zoomBy = (factor: number, sx?: number, sy?: number) => {
    change((current) => zoomAt(current, factor, sx ?? current.width / 2, sy ?? current.height / 2, minScaleFor(current.width), zoomToScale(MAX_ZOOM)));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget && event.target !== canvasRef.current) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    moved.current = 0;
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (previous === undefined) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const others = [...pointers.current.entries()].filter(([id]) => id !== event.pointerId);
    const now = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, now);
    if (others.length === 0) {
      const dx = now.x - previous.x;
      const dy = now.y - previous.y;
      moved.current += Math.hypot(dx, dy);
      if (moved.current > 3) {
        setFollow(false);
        change((current) => panBy(current, dx, dy));
      }
      return;
    }
    // Pinch: zoom by the change of distance about the midpoint, pan by the midpoint's move.
    const other = others[0][1];
    const before = Math.hypot(previous.x - other.x, previous.y - other.y);
    const after = Math.hypot(now.x - other.x, now.y - other.y);
    if (before < 1) {
      return;
    }
    moved.current += Math.abs(after - before);
    setFollow(false);
    const midX = (now.x + other.x) / 2 - rect.left;
    const midY = (now.y + other.y) / 2 - rect.top;
    const shiftX = (now.x - previous.x) / 2;
    const shiftY = (now.y - previous.y) / 2;
    change((current) => panBy(zoomAt(current, after / before, midX, midY, minScaleFor(current.width), zoomToScale(MAX_ZOOM)), shiftX, shiftY));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = 120;
    const pans: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const pan = pans[event.key];
    if (pan !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      setFollow(false);
      change((current) => panBy(current, pan[0], pan[1]));
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      event.stopPropagation();
      zoomBy(2);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      event.stopPropagation();
      zoomBy(0.5);
    }
  };

  const fly = (landmark: Landmark) => {
    setConfirm(null);
    if (engine !== null) {
      void flyToPlace(engine, placeFromLandmark(landmark));
    }
  };

  const scale = view === null ? null : scaleBarFor(view, units);
  const playerPlaced = layout?.placements.get(PLAYER_ID);

  return (
    <section className={styles.worldMap} aria-label="World map" data-testid="world-map" data-zoom={zoom.toFixed(2)} data-follow={follow}>
      <div
        ref={surfaceRef}
        className={styles.surface}
        tabIndex={0}
        role="application"
        aria-label="Map. Drag or use the arrow keys to move, the wheel or plus and minus to zoom."
        data-testid="world-map-surface"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          zoomBy(2, event.clientX - rect.left, event.clientY - rect.top);
        }}
        onKeyDown={onKeyDown}
      >
        <canvas ref={canvasRef} className={styles.canvas} data-testid="world-map-canvas" data-status={status} />

        {LANDMARKS.map((landmark) => {
          const placed = layout?.placements.get(landmark.id);
          if (placed === undefined) {
            return null;
          }
          return (
            <button
              key={landmark.id}
              type="button"
              className={styles.landmarkMarker}
              style={markerTransform(placed)}
              data-testid={`map-landmark-${landmark.id}`}
              data-selected={confirm?.id === landmark.id}
              data-label-side={placed.labelSide ?? 'none'}
              aria-label={`${landmark.name}: fly there`}
              title={landmark.name}
              onPointerDown={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onClick={() => setConfirm(landmark)}
            >
              <span className={styles.landmarkDot} aria-hidden="true" />
              {placed.labelSide !== null ? <span className={styles.markerLabel}>{landmark.name}</span> : null}
            </button>
          );
        })}

        {friends.map((friend) => {
          const placed = layout?.placements.get(`friend:${friend.id}`);
          if (placed === undefined) {
            return null;
          }
          return (
            <div
              key={friend.id}
              className={styles.friendMarker}
              style={markerTransform(placed)}
              data-testid="map-friend"
              data-friend-id={friend.id}
              data-label-side={placed.labelSide ?? 'none'}
              role="img"
              aria-label={friend.name}
            >
              <PlaneIcon size={20} className={styles.friendIcon} style={{ transform: `rotate(${friend.headingDeg}deg)` }} />
              {placed.labelSide !== null ? <span className={styles.markerLabel}>{friend.name}</span> : null}
            </div>
          );
        })}

        {player !== null && playerPlaced !== undefined ? <PlayerMarker player={player} placed={playerPlaced} /> : null}
      </div>

      <div ref={controlsRef} className={styles.mapControls}>
        <button type="button" className={styles.mapButton} aria-label={keyHints ? 'Close the map (Esc)' : 'Close the map'} title={keyHints ? 'Close (Esc)' : 'Close'} data-testid="world-map-close" onClick={close}>
          <CloseIcon size={20} />
        </button>
        <button type="button" className={styles.mapButton} aria-label="Zoom in" title="Zoom in" data-testid="world-map-zoom-in" onClick={() => zoomBy(2)}>
          <PlusIcon size={20} />
        </button>
        <button type="button" className={styles.mapButton} aria-label="Zoom out" title="Zoom out" data-testid="world-map-zoom-out" onClick={() => zoomBy(0.5)}>
          <MinusIcon size={20} />
        </button>
        <button
          type="button"
          className={styles.mapButton}
          aria-label="Centre on my aircraft"
          title="Centre on my aircraft"
          aria-pressed={follow}
          data-testid="world-map-follow"
          onClick={() => {
            setFollow(true);
            if (player !== null) {
              const world = toWorld(player.latDeg, player.lonDeg);
              change((current) => clampView({ ...current, cx: world.x, cy: world.y }));
            }
          }}
        >
          <LocateIcon size={20} />
        </button>
      </div>

      {status === 'loading' || status === 'idle' ? (
        <p className={styles.mapStatus} role="status">
          Loading the map…
        </p>
      ) : null}
      {status === 'failed' ? (
        <div className={styles.mapStatus} role="alert">
          <span>The map data could not be loaded.</span>
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : null}

      <div ref={footerRef} className={styles.mapFooter}>
        {scale !== null ? (
          <span className={styles.scaleBar} data-testid="world-map-scale">
            <span className={styles.scaleLine} style={{ width: `${scale.px.toFixed(0)}px` }} />
            {scale.label}
          </span>
        ) : null}
        <span className={styles.mapCredits}>
          {GAZETTEER_CREDITS.naturalEarth.short} · {GAZETTEER_CREDITS.geonames.short}
        </span>
      </div>

      {confirm !== null ? <FlyConfirm landmark={confirm} player={player} units={units} onFly={fly} onCancel={() => setConfirm(null)} /> : null}
    </section>
  );
}

function markerTransform(placed: MarkerPlacement): { transform: string } {
  return { transform: `translate(${placed.sx.toFixed(1)}px, ${placed.sy.toFixed(1)}px)` };
}

function PlayerMarker({ player, placed }: { player: PlayerMark; placed: MarkerPlacement }) {
  return (
    <div
      className={styles.playerMarker}
      style={markerTransform(placed)}
      data-testid="map-player"
      data-sx={placed.sx.toFixed(1)}
      data-sy={placed.sy.toFixed(1)}
      data-heading={player.headingDeg.toFixed(1)}
      role="img"
      aria-label={`You, heading ${Math.round(player.headingDeg)}°`}
    >
      <PlaneIcon size={30} className={styles.playerIcon} style={{ transform: `rotate(${player.headingDeg}deg)` }} />
    </div>
  );
}

function scaleBarFor(view: MapView, units: UnitSystem): { px: number; label: string } {
  const unit = UNIT_METRES[units];
  const bar = scaleBar(view, 120, unit.metres, niceLength);
  return { px: bar.px, label: `${bar.units.toLocaleString('en-US')} ${unit.label}` };
}

function FlyConfirm({
  landmark,
  player,
  units,
  onFly,
  onCancel,
}: {
  landmark: Landmark;
  player: PlayerMark | null;
  units: UnitSystem;
  onFly: (landmark: Landmark) => void;
  onCancel: () => void;
}) {
  const flyRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    flyRef.current?.focus({ preventScroll: true });
  }, [landmark.id]);
  const approach = describeApproach(units, placeFromLandmark(landmark));
  const distance = player === null ? null : greatCircleDistance(player.latDeg, player.lonDeg, landmark.latDeg, landmark.lonDeg);
  return (
    <div className={styles.confirm} role="dialog" aria-modal="false" aria-labelledby="map-confirm-title" data-testid="map-confirm">
      <div className={styles.confirmThumb}>
        <LandmarkThumbnail landmark={landmark} />
      </div>
      <div className={styles.confirmText}>
        <h2 id="map-confirm-title" className={styles.confirmTitle}>
          Fly to {landmark.name}?
        </h2>
        <p className={styles.confirmDetail}>
          {landmark.country}
          {distance !== null ? ` · ${formatDistance(distance, units)} from you` : ''}
        </p>
        <p className={styles.confirmDetail}>
          You arrive {approach.distance} out, {approach.height} above the ground, heading for it.
        </p>
        <div className={styles.confirmButtons}>
          <Button ref={flyRef} variant="primary" onClick={() => onFly(landmark)} data-testid="map-confirm-fly">
            Fly there
          </Button>
          <Button onClick={onCancel} data-testid="map-confirm-cancel">
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}
