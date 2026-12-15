/**
 * Icons of the search, teleport and map features, drawn like src/components/ui/icons.tsx:
 * 24 x 24 grid, 2 px strokes in `currentColor`, decorative (aria-hidden).
 */
import type { ReactNode } from 'react';
import type { IconProps } from '@/components/ui/icons';

function Icon({ size = 22, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Search: a magnifying glass. */
export function SearchIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </Icon>
  );
}

/** Map: a folded paper map. */
export function MapIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 6.2 8.7 4l6.6 2.2L21 4v13.8L15.3 20l-6.6-2.2L3 20Z" />
      <path d="M8.7 4v13.8M15.3 6.2V20" />
    </Icon>
  );
}

/** Teleport / go anywhere: a paper plane leaving a dashed trail. */
export function TeleportIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m21 3-7.2 18-3.1-7.7L3 10.2Z" />
      <path d="m21 3-10.3 10.3" />
      <path d="M3.5 20.5 6 18M7.5 21.5 9 20" />
    </Icon>
  );
}

/** A landmark: a classical monument with columns. */
export function LandmarkIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 9.5 12 4l9 5.5Z" />
      <path d="M5 20.5h14M4 22h16M6.5 11.5v7M10 11.5v7M14 11.5v7M17.5 11.5v7" />
    </Icon>
  );
}

/** Zoom in. */
export function PlusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

/** Zoom out. */
export function MinusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12h14" />
    </Icon>
  );
}

/** North-up map: an arrow with an N. */
export function NorthUpIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3 7 13h10Z" />
      <path d="M9 21v-5l6 5v-5" />
    </Icon>
  );
}

/** Track-up map: an aircraft arrow pointing up inside a circle. */
export function TrackUpIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="m12 6 4 11-4-2.5L8 17Z" />
    </Icon>
  );
}

/** Two people: friends in a room. */
export function FriendsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <circle cx="17" cy="9" r="2.6" />
      <path d="M16.5 14.1c2.6.3 4.5 2.6 4.5 5.4" />
    </Icon>
  );
}
