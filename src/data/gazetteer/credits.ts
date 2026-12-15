/**
 * Licences of the data behind search, place names and the maps. Shown in the app: the search
 * box lists the ones its results come from, the world map names its sources in its corner, and
 * src/components/search/GoAnywhere.tsx adds GeoNames and OurAirports to the "Data attribution"
 * list (the HUD place name uses them in flight). Scenery credits stay in src/data/attributions.ts.
 */

export interface DataCredit {
  /** Who made the data. */
  name: string;
  /** One line for the screen. */
  short: string;
  licence: string;
  licenceUrl: string;
  sourceUrl: string;
  /** What we use it for. */
  usedFor: string;
}

export const GAZETTEER_CREDITS = {
  geonames: {
    name: 'GeoNames',
    short: 'Places: GeoNames (CC BY 4.0)',
    licence: 'Creative Commons Attribution 4.0',
    licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://www.geonames.org/',
    usedFor: 'City and town names, positions and populations (cities5000 / cities15000 dumps).',
  },
  ourAirports: {
    name: 'OurAirports',
    short: 'Airports: OurAirports (public domain)',
    licence: 'Public domain',
    licenceUrl: 'https://ourairports.com/about.html#credits',
    sourceUrl: 'https://ourairports.com/data/',
    usedFor: 'Large and medium airports with their ICAO and IATA codes.',
  },
  naturalEarth: {
    name: 'Natural Earth',
    short: 'Map: Natural Earth (public domain)',
    licence: 'Public domain',
    licenceUrl: 'https://www.naturalearthdata.com/about/terms-of-use/',
    sourceUrl: 'https://www.naturalearthdata.com/',
    usedFor: 'Coastlines, lakes, borders, major cities and country names on the minimap and world map (1:50m).',
  },
  nominatim: {
    name: 'OpenStreetMap Nominatim',
    short: 'Addresses: Nominatim, © OpenStreetMap contributors (ODbL)',
    licence: 'Open Database License 1.0',
    licenceUrl: 'https://www.openstreetmap.org/copyright',
    sourceUrl: 'https://nominatim.openstreetmap.org/',
    usedFor: 'Street addresses, asked server-side only when our own data has no answer.',
  },
} as const satisfies Record<string, DataCredit>;

export const GAZETTEER_CREDIT_LIST: readonly DataCredit[] = Object.values(GAZETTEER_CREDITS);
