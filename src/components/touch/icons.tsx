/**
 * Icons of the on-screen flight controls: inline SVG on the same 24 x 24 grid and 2 px stroke
 * as src/components/ui/icons.tsx. Decorative: the buttons carry the accessible names.
 */
import type { ReactNode, SVGProps } from 'react';

type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & { size?: number };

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

/** A wing section with its flap raised, and an arrow up. */
export function FlapsUpIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 14c3-2.2 7-2.6 11-1.6l3 .8" />
      <path d="M3 14c3 .8 7 .6 11-.2" />
      <path d="M19 10V3M16 6l3-3 3 3" />
    </Icon>
  );
}

/** A wing section with its flap lowered, and an arrow down. */
export function FlapsDownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2 9c3-2.2 7-2.6 10-1.6" />
      <path d="M2 9c3 .8 6 .6 10-.4" />
      <path d="m12 7.4 4 5" />
      <path d="M19 14v7M16 18l3 3 3-3" />
    </Icon>
  );
}

/** A wheel on a strut. */
export function GearIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 2v8" />
      <circle cx="12" cy="16" r="5.5" />
      <circle cx="12" cy="16" r="1.6" />
    </Icon>
  );
}

/** A brake disc with its calliper. */
export function BrakeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="6.5" />
      <circle cx="12" cy="12" r="2" />
      <path d="M4.3 7.5A9 9 0 0 0 4.3 16.5M19.7 7.5a9 9 0 0 1 0 9" />
    </Icon>
  );
}

/** A "P" in a circle (parking brake). */
export function ParkingBrakeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 17V7h3.2a3 3 0 0 1 0 6H9.5" />
    </Icon>
  );
}

/** A spoiler panel raised on top of a wing. */
export function SpoilerIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2 15c4-2 10-2.6 16-1.4l4 .9" />
      <path d="M2 15c4 1 10 1 20-.5" />
      <path d="m10 13.2 4-6" />
    </Icon>
  );
}

/** A pedal with an arrow pointing left (rudder left, nose left). */
export function RudderLeftIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M19 12H5M10 7l-5 5 5 5" />
    </Icon>
  );
}

/** A pedal with an arrow pointing right (rudder right, nose right). */
export function RudderRightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12h14M14 7l5 5-5 5" />
    </Icon>
  );
}

/** A game controller (settings and help). */
export function GamepadIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7 7h10a5 5 0 0 1 4.8 6.4l-1 3.4a2.5 2.5 0 0 1-4.3.9L14.6 16H9.4l-1.9 1.7a2.5 2.5 0 0 1-4.3-.9l-1-3.4A5 5 0 0 1 7 7Z" />
      <path d="M8 10v4M6 12h4" />
      <circle cx="16" cy="11" r=".6" fill="currentColor" />
      <circle cx="18" cy="13" r=".6" fill="currentColor" />
    </Icon>
  );
}
