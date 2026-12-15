/**
 * EXTENSION POINTS of the main menu (src/components/menu/MainMenu.tsx). Other features plug in
 * here instead of editing the menu's steps. Nothing is rendered for a slot until it is filled.
 *
 * 1. Location search (step 2, "Start location") — for the search feature.
 *    Set `MENU_SLOTS.LocationSearch` to a component. It is rendered at the very top of the step,
 *    above "Where I am" and the landmark list, full width. It receives `LocationSearchProps`:
 *    call `onSelect(place)` with a FlightPlace (kind 'place' for a search result, 'landmark' for
 *    a landmark) and the menu treats it exactly like a picked landmark: the place is selected,
 *    shown in the summary, and "Next" / "Fly" use it (planApproach: 3 km out, 600 m up,
 *    pointed at it). Keep keyboard handling inside the component (Escape in a text field
 *    should clear it and call `event.preventDefault()` so the menu does not see it).
 *
 * 2. Ways to fly together (step 3) — for multiplayer.
 *    Append a SessionMode to `MENU_SLOTS.sessionModes`. Each one becomes a choice next to
 *    "Solo" (icon, label, one-line description). While it is selected, its `Panel` is rendered
 *    under the choices and the menu's own Fly button is hidden: the panel offers its own buttons
 *    (create / join / browse rooms) and, once connected, calls `fly()` to start the flight
 *    with the menu's aircraft, handling mode and place.
 */
import type { ComponentType } from 'react';
import type { IconProps } from '@/components/ui/icons';
import type { AircraftId, HandlingMode } from '@/sim/types';
import type { FlightPlace, FlightTarget } from '@/state/uiStore';

export interface LocationSearchProps {
  /** The place chosen so far (null when none). */
  selected: FlightTarget | null;
  /** Selects a place. */
  onSelect: (place: FlightPlace) => void;
}

export interface SessionPanelProps {
  aircraftId: AircraftId;
  handlingMode: HandlingMode;
  /** The chosen place; null when none is chosen (then the panel should not offer to start). */
  target: FlightTarget | null;
  /**
   * Starts the flight with the menu's choices, exactly like Solo's Fly button: applies the
   * aircraft and handling mode, closes the menu and places the aircraft. Resolves once the
   * aircraft has been placed. `target` overrides the menu's place (e.g. the room's location).
   */
  fly: (target?: FlightTarget) => Promise<void>;
}

export interface SessionMode {
  /** Unique id (stored as the menu's `session` choice). 'solo' is taken. */
  id: string;
  label: string;
  /** One line under the label. */
  description: string;
  Icon: ComponentType<IconProps>;
  Panel: ComponentType<SessionPanelProps>;
}

export interface MenuSlots {
  LocationSearch: ComponentType<LocationSearchProps> | null;
  sessionModes: readonly SessionMode[];
}

export const MENU_SLOTS: MenuSlots = {
  LocationSearch: null,
  sessionModes: [],
};
