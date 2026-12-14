import { describe, expect, it } from 'vitest';
import { NO_E2E, parseE2EFlags } from '@/lib/config';

describe('parseE2EFlags', () => {
  it('is off without ?e2e=1, whatever else the URL says', () => {
    expect(parseE2EFlags('')).toEqual(NO_E2E);
    expect(parseE2EFlags('?world=fixture')).toEqual(NO_E2E);
    expect(parseE2EFlags('?e2e=0&world=offline')).toEqual(NO_E2E);
    expect(parseE2EFlags('?e2e=true&world=offline')).toEqual(NO_E2E);
  });

  it('reads the world override only from the three known names', () => {
    expect(parseE2EFlags('?e2e=1')).toEqual({ enabled: true, world: null });
    expect(parseE2EFlags('?e2e=1&world=open').world).toBe('open');
    expect(parseE2EFlags('?e2e=1&world=offline').world).toBe('offline');
    expect(parseE2EFlags('?e2e=1&world=fixture').world).toBe('fixture');
    expect(parseE2EFlags('?e2e=1&world=google').world).toBeNull();
    expect(parseE2EFlags('?e2e=1&world=ion').world).toBeNull();
    expect(parseE2EFlags('?e2e=1&world=').world).toBeNull();
  });
});
