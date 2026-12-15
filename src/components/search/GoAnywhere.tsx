'use client';

import { useEffect } from 'react';
import { HUD_SLOTS } from '@/components/hud/slots';
import { installMapsE2E } from '@/components/map/e2e';
import { Minimap } from '@/components/map/Minimap';
import { WorldMap } from '@/components/map/WorldMap';
import { MENU_SLOTS, type LocationSearchProps } from '@/components/menu/slots';
import { useEngine } from '@/components/shell/EngineContext';
import { placeFromResult } from '@/components/teleport/flyTo';
import { TeleportDialog } from '@/components/teleport/TeleportDialog';
import { escapeHtml } from '@/data/attributions';
import { GAZETTEER_CREDITS } from '@/data/gazetteer/credits';
import type { Engine } from '@/engine/Engine';
import { flightStore, useFlightStore } from '@/state/flightStore';
import { useUiStore } from '@/state/uiStore';
import { PlaceNameHud } from './PlaceNameHud';
import { SearchBox } from './SearchBox';

/** The main menu's "Start location" step: search above "Where I am" and the landmarks. */
function MenuLocationSearch({ onSelect }: LocationSearchProps) {
  return <SearchBox label="Search for a place, an airport, an address or coordinates" onSelect={(result) => onSelect(placeFromResult(result))} />;
}

// Fill the menu's and the HUD's extension points (src/components/menu/slots.ts, hud/slots.ts).
MENU_SLOTS.LocationSearch = MenuLocationSearch;
HUD_SLOTS.PlaceName = PlaceNameHud;

/** GeoNames (CC BY) and OurAirports in the "Data attribution" list while flying: the HUD names places from them. */
function useGazetteerCredit(engine: Engine | null): void {
  useEffect(() => {
    if (engine === null) {
      return undefined;
    }
    let remove: (() => void) | null = null;
    let cancelled = false;
    // Cesium is already loaded with the engine; importing it here only reuses that chunk.
    void import('cesium').then(({ Credit }) => {
      if (cancelled || engine.disposed || engine.viewer.isDestroyed()) {
        return;
      }
      const { geonames, ourAirports } = GAZETTEER_CREDITS;
      const html = [geonames, ourAirports]
        .map((credit) => `<a href="${escapeHtml(credit.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(credit.short)}</a>`)
        .join(' · ');
      const credit = new Credit(html, false);
      const display = engine.viewer.creditDisplay;
      display.addStaticCredit(credit);
      remove = () => {
        if (!engine.viewer.isDestroyed()) {
          display.removeStaticCredit(credit);
        }
      };
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [engine]);
}

/**
 * "Go anywhere": the corner minimap, the world map (M) and the teleport dialog (T), plus the
 * main menu's place search and the HUD's place name (through their slots). Between the HUD and
 * the menus in the page. The map and the dialog never show together, and both close when a
 * menu (pause, settings, help) opens over the flight.
 */
export function GoAnywhere() {
  const engine = useEngine();
  const started = useUiStore((state) => state.started);
  const overlayOpen = useUiStore((state) => state.overlays.length > 0);
  const spawnPhase = useFlightStore((state) => state.spawn.phase);
  const mapOpen = useFlightStore((state) => state.mapOpen);
  const teleportOpen = useFlightStore((state) => state.teleportOpen);
  useGazetteerCredit(engine);
  // Test hook (only with ?e2e=1, where the engine installs window.__openSkies).
  useEffect(() => (engine === null ? undefined : installMapsE2E()), [engine]);

  // The M and T keys only flip their own flag: the one opened last wins.
  useEffect(
    () =>
      flightStore.subscribe((state, previous) => {
        if (state.mapOpen && state.teleportOpen) {
          flightStore.setState(previous.mapOpen ? { mapOpen: false } : { teleportOpen: false });
        }
      }),
    [],
  );

  useEffect(() => {
    if (overlayOpen && (mapOpen || teleportOpen)) {
      flightStore.setState({ mapOpen: false, teleportOpen: false });
    }
  }, [overlayOpen, mapOpen, teleportOpen]);

  if (engine === null || !started || overlayOpen) {
    return null;
  }
  return (
    <>
      {spawnPhase !== 'idle' && !mapOpen ? <Minimap /> : null}
      {mapOpen ? <WorldMap /> : null}
      {teleportOpen ? <TeleportDialog /> : null}
    </>
  );
}
