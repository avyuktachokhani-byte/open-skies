'use client';

import { MapIcon } from '@/components/search/icons';
import { useKeyLabel } from '@/components/settings/useKeyLabel';
import { ToolbarButton } from '@/components/toolbar/ToolbarButton';
import { flightStore, useFlightStore } from '@/state/flightStore';

/** Toolbar: opens or closes the world map (the same as the M key). */
export function MapButton() {
  const open = useFlightStore((state) => state.mapOpen);
  const shortcut = useKeyLabel('map');
  return (
    <ToolbarButton
      label={open ? 'Close the world map' : 'World map'}
      icon={<MapIcon />}
      shortcut={shortcut}
      pressed={open}
      testId="toolbar-map"
      onPress={() => flightStore.setState({ mapOpen: !open, teleportOpen: false })}
    />
  );
}
