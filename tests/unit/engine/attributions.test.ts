import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ATTRIBUTIONS, ATTRIBUTION_LIST, escapeHtml } from '@/data/attributions';

const FORBIDDEN = /google|googleapis|virtualearth|bing|mapbox|arcgis|esri|ion\.cesium|api\.cesium/i;

describe('attributions', () => {
  it('records name, licence, terms and required text for every source', () => {
    expect(ATTRIBUTION_LIST.length).toBeGreaterThanOrEqual(4);
    for (const entry of ATTRIBUTION_LIST) {
      expect(entry.name.length).toBeGreaterThan(3);
      expect(entry.licence.length).toBeGreaterThan(3);
      expect(entry.url).toMatch(/^https:\/\//);
      expect(entry.termsUrl).toMatch(/^https:\/\//);
      expect(entry.termsQuote.length).toBeGreaterThan(20);
      expect(entry.requiredText.length).toBeGreaterThan(3);
      expect(entry.html.length).toBeGreaterThan(3);
      expect(`${entry.url} ${entry.termsUrl} ${entry.html}`).not.toMatch(FORBIDDEN);
    }
  });

  it('shows the satellite credit exactly as the licence words it', () => {
    expect(ATTRIBUTIONS.satellite.requiredText).toBe(
      'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)',
    );
    expect(ATTRIBUTIONS.satellite.onScreen).toBe(true);
    const visible = ATTRIBUTIONS.satellite.html.replace(/<[^>]+>/g, '').replace('&amp;', '&');
    expect(visible).toBe('EOxCloudless by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)');
    expect(ATTRIBUTIONS.satellite.html).toContain('href="https://cloudless.eox.at"');
  });

  it('lists every notice the terrain tiles require', () => {
    const notices = (ATTRIBUTIONS.terrain.sources ?? []).join('\n');
    for (const needle of [
      'Mapzen',
      'ArcticDEM',
      'Geoscience Australia',
      'offene Daten Österreichs',
      'Open Government Licence – Canada',
      'EU-DEM',
      'ETOPO1',
      'INEGI',
      'Land Information New Zealand',
      'Kartverket',
      'Environment Agency',
      'U.S. Geological Survey',
      'https://registry.opendata.aws/terrain-tiles',
    ]) {
      expect(notices).toContain(needle);
    }
  });

  it('escapes plain text for the credit display', () => {
    expect(escapeHtml('a < b & "c" > d')).toBe('a &lt; b &amp; &quot;c&quot; &gt; d');
  });
});

describe('configuration files', () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');

  it('the content security policy allows the open-data hosts and none of the old ones', () => {
    const config = read('next.config.ts');
    for (const host of ['https://s3.amazonaws.com', 'https://tiles.maps.eox.at', 'https://tiles.openfreemap.org']) {
      expect(config).toContain(host);
    }
    expect(config).not.toMatch(/googleapis|google\.com|cesium\.com|virtualearth/i);
  });

  it('.env.example asks for no scenery keys', () => {
    const names = read('.env.example')
      .split('\n')
      .filter((line) => /^[A-Z_]+=/.test(line))
      .map((line) => line.split('=')[0])
      .sort();
    expect(names).toEqual(['KV_URL', 'NEXT_PUBLIC_WS_URL', 'REDIS_URL']);
  });
});
