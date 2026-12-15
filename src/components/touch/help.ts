/**
 * What the on-screen flight controls do, for the controls help (src/components/settings/
 * ControlsHelp.tsx). Kept next to the controls so the two cannot drift apart.
 */
export interface TouchHelpRow {
  control: string;
  action: string;
}

export const TOUCH_CONTROLS_HELP: readonly TouchHelpRow[] = [
  { control: 'Stick (bottom right)', action: 'Drag: up for nose down, down for nose up, sideways to roll; springs back' },
  { control: 'Rudder buttons', action: 'Hold: rudder left / right (also steers on the ground)' },
  { control: 'Throttle (bottom left)', action: 'Slide up for more power; tap the track to set it there' },
  { control: 'FLAPS up / down', action: 'One notch per tap' },
  { control: 'GEAR', action: 'Landing gear up / down' },
  { control: 'BRAKE', action: 'Wheel brakes while held' },
  { control: 'PARK', action: 'Set / release the parking brake' },
  { control: 'SPLR (airliners)', action: 'Spoilers in / out' },
  { control: 'VIEW, MAP', action: 'Switch view, open the world map' },
];
