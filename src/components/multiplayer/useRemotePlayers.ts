'use client';

import { useTelemetry } from '@/components/hud/useTelemetry';
import type { Engine } from '@/engine/Engine';
import type { RemotePlayerView } from '@/engine/net/MultiplayerSystem';

const EMPTY: readonly RemotePlayerView[] = [];

/** Lists equal for display: same players, same names and types, distances within 10 m. */
function sameForDisplay(previous: readonly RemotePlayerView[] | null, next: readonly RemotePlayerView[]): boolean {
  if (previous === null || previous.length !== next.length) {
    return false;
  }
  return next.every((player, index) => {
    const other = previous[index];
    return (
      other.id === player.id &&
      other.nick === player.nick &&
      other.aircraft === player.aircraft &&
      other.isHost === player.isHost &&
      Math.round(other.distanceM / 10) === Math.round(player.distanceM / 10)
    );
  });
}

/**
 * The other players whose position is known (nearest first), refreshed a few times a second
 * from the engine (positions change every frame; React only needs them for lists).
 */
export function useRemotePlayers(engine: Engine | null, hz = 4): readonly RemotePlayerView[] {
  return useTelemetry(engine, (running) => [...running.multiplayer.remotePlayers()], { hz, equal: sameForDisplay }) ?? EMPTY;
}
