/**
 * Icons of the multiplayer feature, drawn like src/components/ui/icons.tsx: 24 x 24 grid,
 * 2 px strokes in `currentColor`, decorative (aria-hidden; the control carries the name).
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

/** Flying with friends: two people. */
export function PeopleIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="9" cy="8" r="3.4" />
      <path d="M2.5 20c.5-3.8 3.1-6 6.5-6s6 2.2 6.5 6" />
      <path d="M15.5 4.9a3.4 3.4 0 0 1 0 6.3M18 14.4c2 .8 3.2 2.7 3.5 5.6" />
    </Icon>
  );
}

/** Chat: a speech bubble. */
export function ChatIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5Z" />
      <path d="M8 8.8h8M8 12h5" />
    </Icon>
  );
}

/** Copy: two overlapping sheets. */
export function CopyIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="8.5" y="8.5" width="12" height="12" rx="1.8" />
      <path d="M15.5 8.5V5.3a1.8 1.8 0 0 0-1.8-1.8H5.3a1.8 1.8 0 0 0-1.8 1.8v8.4a1.8 1.8 0 0 0 1.8 1.8h3.2" />
    </Icon>
  );
}

/** Refresh: a circular arrow. */
export function RefreshIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4.5V11h-6.5" />
    </Icon>
  );
}

/** Send: a paper plane. */
export function SendIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M21 3 10.5 13.5" />
      <path d="M21 3 14.5 21l-4-7.5L3 9.5Z" />
    </Icon>
  );
}

/** Leave: a door with an arrow out. */
export function LeaveIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M14 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H14" />
      <path d="M10.5 12H21M17.5 8.5 21 12l-3.5 3.5" />
    </Icon>
  );
}

/** Host: a crown. */
export function CrownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.5 8 7.5 12 12 5l4.5 7 4-4-1.8 10H5.3Z" />
      <path d="M5.3 20.5h13.4" />
    </Icon>
  );
}

/** "Everyone go to…": a flag on a pin. */
export function FlagIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 21V4" />
      <path d="M5 4.5h11.5l-2.5 4 2.5 4H5" />
    </Icon>
  );
}
