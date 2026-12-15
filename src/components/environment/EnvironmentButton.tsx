'use client';

import { ToolbarButton } from '@/components/toolbar/ToolbarButton';
import type { IconProps } from '@/components/ui/icons';
import { environmentStore, useEnvironmentStore } from '@/state/environmentStore';
import { flightStore } from '@/state/flightStore';

/** A sun partly behind a cloud (24 x 24, 2 px strokes, like src/components/ui/icons.tsx). */
function SunCloudIcon({ size = 22, ...rest }: IconProps) {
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
      <path d="M8 2.5v1.6M2.5 8h1.6M4.1 4.1l1.1 1.1M11.9 4.1l-1.1 1.1" />
      <path d="M5.3 10.6A3.5 3.5 0 0 1 11.4 7" />
      <path d="M7.5 20.5h10a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6.9 3.1 3.1 0 0 0-.8 6.1Z" />
    </svg>
  );
}

/** Toolbar (order 40): opens or closes the Time & weather panel. */
export function EnvironmentButton() {
  const open = useEnvironmentStore((state) => state.panelOpen);
  return (
    <ToolbarButton
      label={open ? 'Close time and weather' : 'Time and weather'}
      icon={<SunCloudIcon />}
      pressed={open}
      testId="toolbar-time-weather"
      onPress={() => {
        if (!open) {
          // One panel at a time on the right: the map and the teleport dialog close.
          flightStore.setState({ mapOpen: false, teleportOpen: false });
        }
        environmentStore.setState({ panelOpen: !open });
      }}
    />
  );
}
