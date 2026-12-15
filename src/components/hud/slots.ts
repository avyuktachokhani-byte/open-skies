/**
 * EXTENSION POINT of the HUD (src/components/hud/Hud.tsx): the current place name (owner's spec,
 * "HUD: ... current place name").
 *
 * The search / gazetteer feature fills it: set `HUD_SLOTS.PlaceName` to a component that calls
 * its own hook (for example `useNearestPlace()`, sampling the aircraft position through
 * `useTelemetry`) and returns `<HudPlaceName name="Paris" detail="France" />` from
 * ./HudPlaceName.tsx, or null while it knows nothing. The HUD renders it in a line under the
 * heading (top centre), only while flying. Until the slot is filled nothing at all is rendered
 * there.
 *
 *   // e.g. src/components/search/registerHud.ts, imported once by the search feature
 *   HUD_SLOTS.PlaceName = NearestPlaceName;
 */
import type { ComponentType } from 'react';

export interface HudSlots {
  /** Renders the place-name line, or null. */
  PlaceName: ComponentType | null;
}

export const HUD_SLOTS: HudSlots = {
  PlaceName: null,
};
