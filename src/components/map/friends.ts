/**
 * Other players on the minimap and the world map — the API for the multiplayer feature.
 *
 * The maps ask every registered source for its players a few times a second, so a source can
 * hand out interpolated positions without pushing updates:
 *
 *   import { registerFriendsSource } from '@/components/map/friends';
 *   const unregister = registerFriendsSource(() =>
 *     room.players.map((p) => ({ id: p.id, name: p.nickname, latDeg, lonDeg, headingDeg, altitudeM })),
 *   );
 *   // ...when leaving the room:
 *   unregister();
 *
 * With no source registered (solo flight) the maps simply show no friends. Framework-free: the
 * engine or a React component may register.
 */

export interface MapFriend {
  /** Stable while the player is in the room. */
  id: string;
  /** Nickname shown next to the marker. */
  name: string;
  latDeg: number;
  lonDeg: number;
  /** True heading, degrees. */
  headingDeg: number;
  /** Height above mean sea level, metres, when known. */
  altitudeM?: number;
}

export type FriendsSource = () => readonly MapFriend[];

const sources = new Set<FriendsSource>();

/** Adds a source of players; returns the function that removes it. */
export function registerFriendsSource(source: FriendsSource): () => void {
  sources.add(source);
  return () => {
    sources.delete(source);
  };
}

/** Every valid player from every source, now. A source that throws is skipped. */
export function currentFriends(): MapFriend[] {
  const out: MapFriend[] = [];
  for (const source of sources) {
    let list: readonly MapFriend[];
    try {
      list = source();
    } catch {
      continue;
    }
    for (const friend of list) {
      if (
        Number.isFinite(friend.latDeg) &&
        Number.isFinite(friend.lonDeg) &&
        Math.abs(friend.latDeg) <= 90 &&
        Math.abs(friend.lonDeg) <= 180 &&
        Number.isFinite(friend.headingDeg)
      ) {
        out.push(friend);
      }
    }
  }
  return out;
}
