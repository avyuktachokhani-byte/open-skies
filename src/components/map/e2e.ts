/**
 * Test hook for the maps: with `?e2e=1` the running game adds `window.__openSkies.maps`, so an
 * end-to-end test can put friends on the minimap and the world map without a multiplayer room
 * (through the same registerFriendsSource API the multiplayer feature uses).
 */
import type { OpenSkiesE2E } from '@/engine/e2eHook';
import { registerFriendsSource, type MapFriend } from './friends';

export interface MapsE2E {
  /** Replaces the test's friends (an empty list removes them). */
  setFriends(friends: MapFriend[]): void;
}

declare module '@/engine/e2eHook' {
  interface OpenSkiesE2E {
    /** Present while the in-flight maps are mounted in an e2e run. */
    maps?: MapsE2E;
  }
}

/** Adds `maps` to the e2e hook when there is one. @returns the function that removes it. */
export function installMapsE2E(): () => void {
  if (typeof window === 'undefined' || window.__openSkies === undefined) {
    return () => {};
  }
  const hook: OpenSkiesE2E = window.__openSkies;
  let friends: MapFriend[] = [];
  const unregister = registerFriendsSource(() => friends);
  const api: MapsE2E = {
    setFriends(list) {
      friends = list.map((friend) => ({ ...friend }));
    },
  };
  hook.maps = api;
  return () => {
    unregister();
    if (hook.maps === api) {
      delete hook.maps;
    }
  };
}
