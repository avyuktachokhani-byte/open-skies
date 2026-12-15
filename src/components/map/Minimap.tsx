'use client';

import { useMemo, useRef, useState } from 'react';
import { useClientGazetteer } from '@/components/search/clientGazetteer';
import { MapIcon, MinusIcon, NorthUpIcon, PlusIcon, TrackUpIcon } from '@/components/search/icons';
import { useEngine } from '@/components/shell/EngineContext';
import { CloseIcon } from '@/components/ui/icons';
import { LANDMARKS } from '@/data/landmarks';
import { formatDistance } from '@/lib/units';
import { flightStore } from '@/state/flightStore';
import { useSettingsStore } from '@/state/settingsStore';
import { drawMap } from './drawMap';
import { currentFriends } from './friends';
import { useWorldMapData } from './mapData';
import { MINIMAP_RANGES_M, updateMapPrefs, useMapPrefs } from './mapPrefs';
import { nearbyPlaces } from './nearbyPlaces';
import { scaleForGroundDistance, toWorld, type MapView } from './projection';
import { useCanvasSize, useTicker } from './useMapCanvas';
import styles from './map.module.css';

/** Below this ground speed the track is meaningless and track-up follows the heading. */
const TRACK_MIN_SPEED_MS = 5;

/**
 * The corner minimap: the land, water, borders, places and landmarks around the aircraft, the
 * aircraft at the centre, friends when in a room. North-up or track-up, range from 2 km to
 * 500 km to the edge, redrawn about eight times a second. Tapping it opens the world map.
 */
export function Minimap() {
  const shown = useMapPrefs((prefs) => prefs.minimapShown);
  if (!shown) {
    return (
      <button
        type="button"
        className={styles.minimapShow}
        aria-label="Show the minimap"
        title="Show the minimap"
        data-testid="minimap-show"
        onClick={() => updateMapPrefs({ minimapShown: true })}
      >
        <MapIcon />
      </button>
    );
  }
  return <MinimapPanel />;
}

function MinimapPanel() {
  const engine = useEngine();
  const orientation = useMapPrefs((prefs) => prefs.orientation);
  const rangeIndex = useMapPrefs((prefs) => prefs.rangeIndex);
  const units = useSettingsStore((state) => state.units);
  const { map, status } = useWorldMapData();
  const { gazetteer } = useClientGazetteer();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useCanvasSize(canvasRef);
  const [centre, setCentre] = useState<{ latDeg: number; lonDeg: number } | null>(null);
  const rangeM = MINIMAP_RANGES_M[rangeIndex];

  // Gazetteer places within range, refreshed when the aircraft has moved a fifth of the range.
  const places = useMemo(() => (centre === null || gazetteer === null ? [] : nearbyPlaces(gazetteer, centre, rangeM * 1.5, 40)), [centre, gazetteer, rangeM]);

  useTicker(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (engine === null || size === null || !ctx) {
      return;
    }
    const t = engine.telemetry;
    if (!Number.isFinite(t.latDeg) || !Number.isFinite(t.lonDeg)) {
      return;
    }
    if (centre === null || Math.abs(centre.latDeg - t.latDeg) * 111_000 > rangeM / 5 || Math.abs(centre.lonDeg - t.lonDeg) * 111_000 * Math.cos((t.latDeg * Math.PI) / 180) > rangeM / 5) {
      setCentre({ latDeg: t.latDeg, lonDeg: t.lonDeg });
    }
    const up = t.groundSpeedMs >= TRACK_MIN_SPEED_MS ? t.trackDeg : t.headingDeg;
    const radiusPx = Math.min(size.width, size.height) / 2;
    const world = toWorld(t.latDeg, t.lonDeg);
    const view: MapView = {
      cx: world.x,
      cy: world.y,
      scale: scaleForGroundDistance(t.latDeg, rangeM, radiusPx),
      rotationRad: orientation === 'track-up' ? (-up * Math.PI) / 180 : 0,
      width: size.width,
      height: size.height,
    };
    drawMap(ctx, view, map, {
      style: 'mini',
      dpr: size.dpr,
      places,
      landmarks: LANDMARKS,
      friends: currentFriends(),
      player: { latDeg: t.latDeg, lonDeg: t.lonDeg, headingDeg: t.headingDeg },
      // The north badge, the hide button and the range label.
      reserved: [
        { x0: size.width / 2 - 14, y0: 0, x1: size.width / 2 + 14, y1: 26 },
        { x0: size.width - 34, y0: 0, x1: size.width, y1: 34 },
        { x0: 0, y0: size.height - 28, x1: 84, y1: size.height },
      ],
    });
    canvas?.setAttribute('data-heading', t.headingDeg.toFixed(1));
    canvas?.setAttribute('data-rotation', ((view.rotationRad * 180) / Math.PI).toFixed(1));
  }, 8);

  const trackUp = orientation === 'track-up';
  return (
    <section className={styles.minimap} aria-label="Minimap" data-testid="minimap" data-orientation={orientation} data-range-m={rangeM}>
      <div className={styles.minimapFrame}>
        <canvas
          ref={canvasRef}
          className={styles.minimapCanvas}
          role="button"
          tabIndex={0}
          aria-label="Minimap: open the world map"
          data-testid="minimap-canvas"
          data-status={status}
          onClick={() => flightStore.setState({ mapOpen: true, teleportOpen: false })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              event.stopPropagation();
              flightStore.setState({ mapOpen: true, teleportOpen: false });
            }
          }}
        />
        {trackUp ? null : (
          <span className={styles.minimapNorth} aria-hidden="true">
            N
          </span>
        )}
        <span className={styles.minimapRange} data-testid="minimap-range">
          {formatDistance(rangeM, units)}
        </span>
        <button
          type="button"
          className={styles.minimapHide}
          aria-label="Hide the minimap"
          title="Hide the minimap"
          data-testid="minimap-hide"
          onClick={() => updateMapPrefs({ minimapShown: false })}
        >
          <CloseIcon size={14} />
        </button>
      </div>
      <div className={styles.minimapControls}>
        <button
          type="button"
          className={styles.mapButton}
          aria-pressed={trackUp}
          aria-label={trackUp ? 'Track up: switch to north up' : 'North up: switch to track up'}
          title={trackUp ? 'Track up (tap for north up)' : 'North up (tap for track up)'}
          data-testid="minimap-orientation"
          onClick={() => updateMapPrefs({ orientation: trackUp ? 'north-up' : 'track-up' })}
        >
          {trackUp ? <TrackUpIcon size={20} /> : <NorthUpIcon size={20} />}
        </button>
        <button
          type="button"
          className={styles.mapButton}
          aria-label="Zoom in (shorter range)"
          title="Zoom in"
          data-testid="minimap-zoom-in"
          disabled={rangeIndex === 0}
          onClick={() => updateMapPrefs({ rangeIndex: rangeIndex - 1 })}
        >
          <PlusIcon size={20} />
        </button>
        <button
          type="button"
          className={styles.mapButton}
          aria-label="Zoom out (longer range)"
          title="Zoom out"
          data-testid="minimap-zoom-out"
          disabled={rangeIndex === MINIMAP_RANGES_M.length - 1}
          onClick={() => updateMapPrefs({ rangeIndex: rangeIndex + 1 })}
        >
          <MinusIcon size={20} />
        </button>
      </div>
    </section>
  );
}
