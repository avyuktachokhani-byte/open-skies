/**
 * Text and lists of the About & credits screen that are not kept elsewhere: the landmark model
 * notice, the time-zone data, and the software libraries the game ships with (their licences as
 * their package.json files declare them). Pure data.
 */

export type CreditsSectionId = 'about' | 'world' | 'places' | 'aircraft' | 'landmarks' | 'software';

/** Section headings, in screen order. */
export const CREDITS_SECTIONS: Record<CreditsSectionId, string> = {
  about: 'About',
  world: 'World data',
  places: 'Places, maps and time zones',
  aircraft: 'Aircraft and cockpits',
  landmarks: 'Landmarks',
  software: 'Software',
};

/** The landmark models are ours, like the aircraft (scripts/build-models/landmarks). */
export const LANDMARK_MODEL_NOTICE =
  'Landmark models are original procedural models by the Open Skies project, built to published dimensions and ' +
  'placed by OpenStreetMap outlines; no third-party 3D model is used. Each lists the sources of its figures.';

export interface SimpleCredit {
  name: string;
  /** What it is used for. */
  use: string;
  licence: string;
  url: string;
}

/** Local time where the aircraft is (src/engine/world/sky/timeZone.ts). */
export const TIME_ZONE_CREDITS: readonly SimpleCredit[] = [
  {
    name: '@photostructure/tz-lookup',
    use: 'Which time zone a point is in, offline (a compressed grid of the zone boundaries).',
    licence: 'CC0 1.0 (code); zone boundaries from timezone-boundary-builder, below',
    url: 'https://github.com/photostructure/tz-lookup',
  },
  {
    name: 'timezone-boundary-builder (Evan Siroky)',
    use: 'The time zone boundaries the lookup is built from, made from OpenStreetMap data.',
    licence: 'Open Database License (ODbL) 1.0, © OpenStreetMap contributors',
    url: 'https://github.com/evansiroky/timezone-boundary-builder',
  },
  {
    name: 'IANA Time Zone Database (through the browser)',
    use: 'UTC offsets and daylight saving rules for any date.',
    licence: 'Public domain',
    url: 'https://www.iana.org/time-zones',
  },
];

export interface SoftwareCredit {
  name: string;
  licence: string;
  url: string;
}

/** The libraries in the shipped game (package.json dependencies). */
export const SOFTWARE_CREDITS: readonly SoftwareCredit[] = [
  { name: 'CesiumJS', licence: 'Apache-2.0', url: 'https://github.com/CesiumGS/cesium' },
  { name: 'three.js', licence: 'MIT', url: 'https://github.com/mrdoob/three.js' },
  { name: 'React', licence: 'MIT', url: 'https://github.com/facebook/react' },
  { name: 'Next.js', licence: 'MIT', url: 'https://github.com/vercel/next.js' },
  { name: 'Vercel Functions (@vercel/functions)', licence: 'Apache-2.0', url: 'https://github.com/vercel/vercel' },
  { name: 'Zustand', licence: 'MIT', url: 'https://github.com/pmndrs/zustand' },
  { name: 'Zod', licence: 'MIT', url: 'https://github.com/colinhacks/zod' },
  { name: 'ws', licence: 'MIT', url: 'https://github.com/websockets/ws' },
  { name: 'ioredis', licence: 'MIT', url: 'https://github.com/redis/ioredis' },
  { name: 'earcut', licence: 'ISC', url: 'https://github.com/mapbox/earcut' },
  { name: 'pbf', licence: 'BSD-3-Clause', url: 'https://github.com/mapbox/pbf' },
  { name: '@mapbox/vector-tile', licence: 'BSD-3-Clause', url: 'https://github.com/mapbox/vector-tile-js' },
  { name: '@photostructure/tz-lookup', licence: 'CC0-1.0', url: 'https://github.com/photostructure/tz-lookup' },
];
