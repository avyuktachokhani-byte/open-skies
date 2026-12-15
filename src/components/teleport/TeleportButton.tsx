'use client';

import { TeleportIcon } from '@/components/search/icons';
import { useKeyLabel } from '@/components/settings/useKeyLabel';
import { ToolbarButton } from '@/components/toolbar/ToolbarButton';
import { flightStore, useFlightStore } from '@/state/flightStore';

/** Toolbar: opens "Go anywhere" (the same as the T key). */
export function TeleportButton() {
  const open = useFlightStore((state) => state.teleportOpen);
  const shortcut = useKeyLabel('teleport');
  return (
    <ToolbarButton
      label="Go anywhere"
      icon={<TeleportIcon />}
      shortcut={shortcut}
      pressed={open}
      testId="toolbar-teleport"
      onPress={() => flightStore.setState({ teleportOpen: !open, mapOpen: false })}
    />
  );
}
