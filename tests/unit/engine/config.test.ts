import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_E2E, parseE2EFlags, readWorldKeys } from '@/lib/config';

describe('parseE2EFlags', () => {
  it('ignores every switch unless e2e=1 is present', () => {
    for (const search of ['', '?', '?world=offline', '?e2eTileset=1', '?e2e=0&world=offline', '?e2e=true&e2eTileset=1', '?E2E=1']) {
      expect(parseE2EFlags(search)).toEqual(NO_E2E);
    }
  });

  it('enables the hook alone with e2e=1', () => {
    expect(parseE2EFlags('?e2e=1')).toEqual({ enabled: true, worldOverride: null, tileset: false });
  });

  it('reads the world override and the fixture switch', () => {
    expect(parseE2EFlags('?e2e=1&world=offline&e2eTileset=1')).toEqual({
      enabled: true,
      worldOverride: 'offline',
      tileset: true,
    });
    expect(parseE2EFlags('e2e=1&world=ion').worldOverride).toBe('ion');
    expect(parseE2EFlags('?e2e=1&world=google').worldOverride).toBe('google');
  });

  it('drops an unknown world name and a fixture switch that is not exactly 1', () => {
    expect(parseE2EFlags('?e2e=1&world=mars&e2eTileset=yes')).toEqual({
      enabled: true,
      worldOverride: null,
      tileset: false,
    });
  });
});

describe('readWorldKeys', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reports unset and blank keys as null', () => {
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_MAPS_TILES_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_CESIUM_ION_TOKEN', '   ');
    expect(readWorldKeys()).toEqual({ googleKey: null, ionToken: null });
  });

  it('trims configured keys', () => {
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_MAPS_TILES_KEY', ' g-key\n');
    vi.stubEnv('NEXT_PUBLIC_CESIUM_ION_TOKEN', 'ion-token');
    expect(readWorldKeys()).toEqual({ googleKey: 'g-key', ionToken: 'ion-token' });
  });
});
