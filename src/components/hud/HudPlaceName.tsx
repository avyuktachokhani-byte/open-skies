import styles from './hud.module.css';

export interface HudPlaceNameProps {
  /** The place, e.g. "Paris". */
  name: string;
  /** Second part in a dimmer tone, e.g. "France" or "12 km NE". */
  detail?: string;
}

/**
 * How the HUD shows the current place name (see ./slots.ts): one line under the heading. For the
 * component that fills HUD_SLOTS.PlaceName.
 */
export function HudPlaceName({ name, detail }: HudPlaceNameProps) {
  return (
    <span className={styles.placeName} data-testid="hud-place-name">
      <span className={styles.placeNameMain}>{name}</span>
      {detail !== undefined && detail !== '' ? <span className={styles.placeNameDetail}>{detail}</span> : null}
    </span>
  );
}
