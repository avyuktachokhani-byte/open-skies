/**
 * Data loaded once on first need and shared by every component that asks (the gazetteer, the
 * world-map data): a tiny store with a React hook. A failed load is not logged (the UI says
 * what is missing instead) and can be retried.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';

export type ResourceStatus = 'idle' | 'loading' | 'ready' | 'failed';

export interface ResourceState<T> {
  status: ResourceStatus;
  value: T | null;
}

export interface LazyResource<T> {
  /** Starts loading (once; again after a failure). Resolves with the value, or null on failure. */
  load(): Promise<T | null>;
  readonly state: ResourceState<T>;
  subscribe(listener: () => void): () => void;
}

export function createLazyResource<T>(fetchValue: () => Promise<T>): LazyResource<T> {
  let state: ResourceState<T> = { status: 'idle', value: null };
  let pending: Promise<T | null> | null = null;
  const listeners = new Set<() => void>();
  const set = (next: ResourceState<T>) => {
    state = next;
    for (const listener of [...listeners]) {
      listener();
    }
  };
  return {
    get state() {
      return state;
    },
    load() {
      if (state.value !== null) {
        return Promise.resolve(state.value);
      }
      if (pending !== null) {
        return pending;
      }
      set({ status: 'loading', value: null });
      pending = (async () => {
        try {
          const value = await fetchValue();
          set({ status: 'ready', value });
          return value;
        } catch {
          set({ status: 'failed', value: null });
          return null;
        } finally {
          pending = null;
        }
      })();
      return pending;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const IDLE = { status: 'idle', value: null } as const;

/** The resource for a component; starts loading it when `load` is true. */
export function useLazyResource<T>(
  resource: LazyResource<T>,
  load = true,
): { status: ResourceStatus; value: T | null; retry: () => void } {
  const current = useSyncExternalStore(
    resource.subscribe,
    () => resource.state,
    () => IDLE as ResourceState<T>,
  );
  useEffect(() => {
    if (load && current.status === 'idle') {
      void resource.load();
    }
  }, [load, current.status, resource]);
  const retry = useCallback(() => {
    void resource.load();
  }, [resource]);
  return { status: current.status, value: current.value, retry };
}
