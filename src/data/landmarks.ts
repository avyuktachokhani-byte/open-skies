/**
 * The owner's 50 landmarks: where they are and what they are. Pure data, no imports.
 *
 * Coordinates are exactly the owner's list (degrees, south / west negative); they are the
 * place to fly to and the label position. Where one of our own 3D models stands there, its
 * placement (anchor, heading, collision) is in the generated model manifest
 * `src/data/landmarkModels.ts`, keyed by the same `id`.
 *
 * kind:
 *   'structure' a man-made object we model ourselves (procedural GLB, real dimensions)
 *   'natural'   the real terrain is the landmark; nothing is modelled
 *   'mixed'     a natural setting that is part of the attraction plus something the elevation
 *               data cannot show (the terrain does the setting, a model does the rest): a
 *               man-made object on it, or, for the three waterfalls, the falling water and the
 *               river surfaces (30 m elevation data shows a waterfall only as a cliff)
 */

export type LandmarkRegion = 'Americas' | 'Europe' | 'Middle East & Africa' | 'Asia' | 'Oceania';

export const LANDMARK_REGIONS: readonly LandmarkRegion[] = [
  'Americas',
  'Europe',
  'Middle East & Africa',
  'Asia',
  'Oceania',
];

export type LandmarkKind = 'structure' | 'natural' | 'mixed';

/**
 * A camera view that shows the landmark well (for teleport presets and thumbnails). Chosen by
 * looking at the place in the app; not set for any landmark yet.
 */
export interface LandmarkView {
  /** Where the camera / aircraft is, degrees. */
  latDeg: number;
  lonDeg: number;
  /** Height above the ground, metres. */
  aglM: number;
  /** True heading the view looks along, degrees. */
  headingDeg: number;
  /** Degrees above the horizon (negative looks down). */
  pitchDeg: number;
}

export interface Landmark {
  /** Stable kebab-case id; also the model file name (public/models/landmarks/<id>.glb). */
  id: string;
  name: string;
  region: LandmarkRegion;
  /** Country (or countries, for landmarks on a border). */
  country: string;
  latDeg: number;
  lonDeg: number;
  kind: LandmarkKind;
  /** One line for lists and the HUD. */
  description: string;
  /** Not chosen yet: to be set by looking at each place in the app. */
  suggestedView?: LandmarkView;
}

export const LANDMARKS: readonly Landmark[] = [
  // Americas
  {
    id: 'empire-state-building',
    name: 'Manhattan / Empire State Building',
    region: 'Americas',
    country: 'United States',
    latDeg: 40.7484,
    lonDeg: -73.9857,
    kind: 'structure',
    description: 'Art Deco skyscraper of 1931 in Midtown Manhattan, 443 m to the tip of its mast.',
  },
  {
    id: 'statue-of-liberty',
    name: 'Statue of Liberty',
    region: 'Americas',
    country: 'United States',
    latDeg: 40.6892,
    lonDeg: -74.0445,
    kind: 'structure',
    description: 'Copper statue on Liberty Island in New York Harbor, 93 m from the ground to the torch.',
  },
  {
    id: 'golden-gate-bridge',
    name: 'Golden Gate Bridge',
    region: 'Americas',
    country: 'United States',
    latDeg: 37.8199,
    lonDeg: -122.4783,
    kind: 'structure',
    description: 'Suspension bridge of 1937 across the Golden Gate strait: 1 280 m main span, 227 m towers.',
  },
  {
    id: 'grand-canyon',
    name: 'Grand Canyon',
    region: 'Americas',
    country: 'United States',
    latDeg: 36.1069,
    lonDeg: -112.1129,
    kind: 'natural',
    description: 'Canyon cut by the Colorado River in Arizona, up to 1.8 km deep and 29 km wide.',
  },
  {
    id: 'hollywood-sign',
    name: 'Hollywood Sign',
    region: 'Americas',
    country: 'United States',
    latDeg: 34.1341,
    lonDeg: -118.3215,
    kind: 'mixed',
    description: 'Nine white letters, 13.7 m tall, on the slope of Mount Lee above Los Angeles.',
  },
  {
    id: 'las-vegas-strip',
    name: 'Las Vegas Strip',
    region: 'Americas',
    country: 'United States',
    latDeg: 36.1147,
    lonDeg: -115.1728,
    kind: 'structure',
    description: 'Boulevard of resort hotels and casinos in the Mojave Desert, Nevada.',
  },
  {
    id: 'niagara-falls',
    name: 'Niagara Falls',
    region: 'Americas',
    country: 'Canada / United States',
    latDeg: 43.0799,
    lonDeg: -79.0747,
    kind: 'mixed',
    description: 'Three waterfalls on the Niagara River; the Horseshoe Falls drop about 51 m.',
  },
  {
    id: 'cn-tower',
    name: 'CN Tower',
    region: 'Americas',
    country: 'Canada',
    latDeg: 43.6426,
    lonDeg: -79.3871,
    kind: 'structure',
    description: 'Concrete communications tower of 1976 on the Toronto waterfront, 553 m tall.',
  },
  {
    id: 'chichen-itza',
    name: 'Chichén Itzá',
    region: 'Americas',
    country: 'Mexico',
    latDeg: 20.6843,
    lonDeg: -88.5678,
    kind: 'structure',
    description: 'Maya city in Yucatán; the stepped pyramid El Castillo rises about 30 m.',
  },
  {
    id: 'christ-the-redeemer',
    name: 'Christ the Redeemer',
    region: 'Americas',
    country: 'Brazil',
    latDeg: -22.9519,
    lonDeg: -43.2105,
    kind: 'mixed',
    description: 'Art Deco statue of 1931 on the 710 m summit of Corcovado above Rio de Janeiro.',
  },
  {
    id: 'machu-picchu',
    name: 'Machu Picchu',
    region: 'Americas',
    country: 'Peru',
    latDeg: -13.1631,
    lonDeg: -72.545,
    kind: 'mixed',
    description: '15th-century Inca citadel on a ridge 2 430 m high above the Urubamba valley.',
  },
  {
    id: 'iguazu-falls',
    name: 'Iguazu Falls',
    region: 'Americas',
    country: 'Argentina / Brazil',
    latDeg: -25.6953,
    lonDeg: -54.4367,
    kind: 'mixed',
    description: 'Some 275 cascades of the Iguazu River along nearly 3 km, around the Devil’s Throat.',
  },
  // Europe
  {
    id: 'eiffel-tower',
    name: 'Eiffel Tower',
    region: 'Europe',
    country: 'France',
    latDeg: 48.8584,
    lonDeg: 2.2945,
    kind: 'structure',
    description: 'Wrought-iron lattice tower of 1889 on the Champ de Mars in Paris, 330 m tall.',
  },
  {
    id: 'big-ben-westminster',
    name: 'Big Ben / Westminster',
    region: 'Europe',
    country: 'United Kingdom',
    latDeg: 51.5007,
    lonDeg: -0.1246,
    kind: 'structure',
    description: 'The Palace of Westminster on the Thames and its 96 m clock tower, the Elizabeth Tower.',
  },
  {
    id: 'tower-bridge',
    name: 'Tower Bridge',
    region: 'Europe',
    country: 'United Kingdom',
    latDeg: 51.5055,
    lonDeg: -0.0754,
    kind: 'structure',
    description: 'Combined bascule and suspension bridge of 1894 over the Thames, with two 65 m towers.',
  },
  {
    id: 'stonehenge',
    name: 'Stonehenge',
    region: 'Europe',
    country: 'United Kingdom',
    latDeg: 51.1789,
    lonDeg: -1.8262,
    kind: 'structure',
    description: 'Prehistoric ring of standing stones on Salisbury Plain, raised around 2500 BC.',
  },
  {
    id: 'mont-saint-michel',
    name: 'Mont-Saint-Michel',
    region: 'Europe',
    country: 'France',
    latDeg: 48.6361,
    lonDeg: -1.5115,
    kind: 'mixed',
    description: 'Tidal island in Normandy crowned by a medieval abbey, its spire 170 m above the bay.',
  },
  {
    id: 'colosseum',
    name: 'Colosseum',
    region: 'Europe',
    country: 'Italy',
    latDeg: 41.8902,
    lonDeg: 12.4922,
    kind: 'structure',
    description: 'Elliptical Roman amphitheatre of AD 80 in the centre of Rome, 189 m long and 48 m high.',
  },
  {
    id: 'st-peters-basilica',
    name: 'St. Peter’s Basilica',
    region: 'Europe',
    country: 'Vatican City',
    latDeg: 41.9022,
    lonDeg: 12.4539,
    kind: 'structure',
    description: 'Renaissance basilica in Vatican City whose dome rises 136.6 m above St. Peter’s Square.',
  },
  {
    id: 'leaning-tower-of-pisa',
    name: 'Leaning Tower of Pisa',
    region: 'Europe',
    country: 'Italy',
    latDeg: 43.723,
    lonDeg: 10.3966,
    kind: 'structure',
    description: 'Freestanding marble bell tower of Pisa Cathedral, 56 m tall and leaning about 4 degrees.',
  },
  {
    id: 'venice-st-marks',
    name: 'Venice / St Mark’s',
    region: 'Europe',
    country: 'Italy',
    latDeg: 45.4341,
    lonDeg: 12.3388,
    kind: 'structure',
    description: 'St Mark’s Square in the lagoon city of Venice, with the basilica and the 99 m campanile.',
  },
  {
    id: 'sagrada-familia',
    name: 'Sagrada Família',
    region: 'Europe',
    country: 'Spain',
    latDeg: 41.4036,
    lonDeg: 2.1744,
    kind: 'structure',
    description: 'Gaudí’s basilica in Barcelona, under construction since 1882; its central tower passes 170 m.',
  },
  {
    id: 'acropolis',
    name: 'Acropolis',
    region: 'Europe',
    country: 'Greece',
    latDeg: 37.9715,
    lonDeg: 23.7267,
    kind: 'mixed',
    description: 'Rock citadel above Athens carrying the Parthenon and other 5th-century BC temples.',
  },
  {
    id: 'santorini-oia',
    name: 'Santorini (Oia)',
    region: 'Europe',
    country: 'Greece',
    latDeg: 36.4618,
    lonDeg: 25.3753,
    kind: 'mixed',
    description: 'White village on the rim of Santorini’s flooded volcanic caldera in the Aegean.',
  },
  {
    id: 'brandenburg-gate',
    name: 'Brandenburg Gate',
    region: 'Europe',
    country: 'Germany',
    latDeg: 52.5163,
    lonDeg: 13.3777,
    kind: 'structure',
    description: 'Neoclassical sandstone gate of 1791 in Berlin, 26 m high, crowned by the Quadriga.',
  },
  {
    id: 'neuschwanstein-castle',
    name: 'Neuschwanstein Castle',
    region: 'Europe',
    country: 'Germany',
    latDeg: 47.5576,
    lonDeg: 10.7498,
    kind: 'structure',
    description: 'Romanesque Revival palace of King Ludwig II on a crag above the Pöllat gorge, Bavaria.',
  },
  {
    id: 'matterhorn',
    name: 'Matterhorn',
    region: 'Europe',
    country: 'Switzerland / Italy',
    latDeg: 45.9763,
    lonDeg: 7.6586,
    kind: 'natural',
    description: 'Pyramidal peak of the Pennine Alps above Zermatt, 4 478 m high.',
  },
  {
    id: 'st-basils-red-square',
    name: 'St. Basil’s / Red Square',
    region: 'Europe',
    country: 'Russia',
    latDeg: 55.7525,
    lonDeg: 37.6231,
    kind: 'structure',
    description: 'Red Square in Moscow and St. Basil’s Cathedral of 1561 with its painted onion domes.',
  },
  {
    id: 'hagia-sophia',
    name: 'Hagia Sophia',
    region: 'Europe',
    country: 'Türkiye',
    latDeg: 41.0086,
    lonDeg: 28.9802,
    kind: 'structure',
    description: 'Domed basilica of AD 537 in Istanbul, the dome 55.6 m above the floor.',
  },
  // Middle East & Africa
  {
    id: 'pyramids-of-giza',
    name: 'Pyramids of Giza',
    region: 'Middle East & Africa',
    country: 'Egypt',
    latDeg: 29.9792,
    lonDeg: 31.1342,
    kind: 'structure',
    description: 'The pyramids of Khufu, Khafre and Menkaure and the Great Sphinx on the Giza plateau.',
  },
  {
    id: 'petra',
    name: 'Petra',
    region: 'Middle East & Africa',
    country: 'Jordan',
    latDeg: 30.3285,
    lonDeg: 35.4444,
    kind: 'mixed',
    description: 'Nabataean city carved into rose-red sandstone cliffs, reached through the Siq gorge.',
  },
  {
    id: 'jerusalem-old-city',
    name: 'Jerusalem Old City',
    region: 'Middle East & Africa',
    country: 'Jerusalem (status disputed)',
    latDeg: 31.778,
    lonDeg: 35.2354,
    kind: 'structure',
    description: 'Walled city of 0.9 km² with the Dome of the Rock, the Western Wall and the Holy Sepulchre.',
  },
  {
    id: 'burj-khalifa',
    name: 'Burj Khalifa',
    region: 'Middle East & Africa',
    country: 'United Arab Emirates',
    latDeg: 25.1972,
    lonDeg: 55.2744,
    kind: 'structure',
    description: 'Skyscraper in Dubai completed in 2010, the world’s tallest building at 828 m.',
  },
  {
    id: 'palm-jumeirah',
    name: 'Palm Jumeirah',
    region: 'Middle East & Africa',
    country: 'United Arab Emirates',
    latDeg: 25.1124,
    lonDeg: 55.139,
    kind: 'structure',
    description: 'Artificial palm-shaped island off Dubai, reclaimed from the sea between 2001 and 2006.',
  },
  {
    id: 'table-mountain',
    name: 'Table Mountain',
    region: 'Middle East & Africa',
    country: 'South Africa',
    latDeg: -33.9628,
    lonDeg: 18.4098,
    kind: 'natural',
    description: 'Flat-topped sandstone massif above Cape Town, 1 085 m at Maclear’s Beacon.',
  },
  {
    id: 'victoria-falls',
    name: 'Victoria Falls',
    region: 'Middle East & Africa',
    country: 'Zambia / Zimbabwe',
    latDeg: -17.9243,
    lonDeg: 25.8572,
    kind: 'mixed',
    description: 'The Zambezi drops up to 108 m into a 1.7 km wide chasm on the Zambia–Zimbabwe border.',
  },
  // Asia
  {
    id: 'taj-mahal',
    name: 'Taj Mahal',
    region: 'Asia',
    country: 'India',
    latDeg: 27.1751,
    lonDeg: 78.0421,
    kind: 'structure',
    description: 'White marble mausoleum of 1653 on the Yamuna in Agra, 73 m to the dome finial.',
  },
  {
    id: 'gateway-of-india',
    name: 'Gateway of India',
    region: 'Asia',
    country: 'India',
    latDeg: 18.922,
    lonDeg: 72.8347,
    kind: 'structure',
    description: 'Basalt arch of 1924 on the Mumbai waterfront, 26 m high, facing the Arabian Sea.',
  },
  {
    id: 'mount-everest',
    name: 'Mount Everest',
    region: 'Asia',
    country: 'Nepal / China',
    latDeg: 27.9881,
    lonDeg: 86.925,
    kind: 'natural',
    description: 'Earth’s highest mountain, 8 849 m, on the crest of the Himalaya.',
  },
  {
    id: 'great-wall-mutianyu',
    name: 'Great Wall (Mutianyu)',
    region: 'Asia',
    country: 'China',
    latDeg: 40.4319,
    lonDeg: 116.5704,
    kind: 'mixed',
    description: 'Restored Ming-dynasty section of the Great Wall following forested ridges north of Beijing.',
  },
  {
    id: 'forbidden-city',
    name: 'Forbidden City',
    region: 'Asia',
    country: 'China',
    latDeg: 39.9163,
    lonDeg: 116.3972,
    kind: 'structure',
    description: 'Walled imperial palace of the Ming and Qing emperors in Beijing, 961 m by 753 m.',
  },
  {
    id: 'shanghai-bund',
    name: 'Shanghai Bund / Oriental Pearl',
    region: 'Asia',
    country: 'China',
    latDeg: 31.2397,
    lonDeg: 121.4998,
    kind: 'structure',
    description: 'Huangpu riverfront of Shanghai, facing the 468 m Oriental Pearl Tower in Pudong.',
  },
  {
    id: 'victoria-harbour',
    name: 'Victoria Harbour, Hong Kong',
    region: 'Asia',
    country: 'Hong Kong, China',
    latDeg: 22.2934,
    lonDeg: 114.1694,
    kind: 'mixed',
    description: 'Deep natural harbour between Hong Kong Island and Kowloon, lined by skyscrapers.',
  },
  {
    id: 'mount-fuji',
    name: 'Mount Fuji',
    region: 'Asia',
    country: 'Japan',
    latDeg: 35.3606,
    lonDeg: 138.7274,
    kind: 'natural',
    description: 'Japan’s highest peak, an active stratovolcano 3 776 m high.',
  },
  {
    id: 'tokyo-tower',
    name: 'Tokyo Tower',
    region: 'Asia',
    country: 'Japan',
    latDeg: 35.6586,
    lonDeg: 139.7454,
    kind: 'structure',
    description: 'Orange-and-white lattice tower of 1958 in Minato, Tokyo, 333 m tall.',
  },
  {
    id: 'angkor-wat',
    name: 'Angkor Wat',
    region: 'Asia',
    country: 'Cambodia',
    latDeg: 13.4125,
    lonDeg: 103.867,
    kind: 'structure',
    description: '12th-century temple complex near Siem Reap inside a 1.5 km by 1.3 km moat.',
  },
  {
    id: 'marina-bay-sands',
    name: 'Marina Bay Sands',
    region: 'Asia',
    country: 'Singapore',
    latDeg: 1.2834,
    lonDeg: 103.8607,
    kind: 'structure',
    description: 'Three 55-storey hotel towers in Singapore joined by a 340 m rooftop SkyPark.',
  },
  {
    id: 'petronas-towers',
    name: 'Petronas Towers',
    region: 'Asia',
    country: 'Malaysia',
    latDeg: 3.1579,
    lonDeg: 101.7116,
    kind: 'structure',
    description: 'Twin 452 m skyscrapers in Kuala Lumpur linked by a skybridge on floors 41 and 42.',
  },
  // Oceania
  {
    id: 'sydney-opera-house',
    name: 'Sydney Opera House',
    region: 'Oceania',
    country: 'Australia',
    latDeg: -33.8568,
    lonDeg: 151.2153,
    kind: 'structure',
    description: 'Performing-arts centre of 1973 on Bennelong Point with sail-like roof shells.',
  },
  {
    id: 'uluru',
    name: 'Uluru',
    region: 'Oceania',
    country: 'Australia',
    latDeg: -25.3444,
    lonDeg: 131.0369,
    kind: 'natural',
    description: 'Sandstone monolith in central Australia rising 348 m above the surrounding plain.',
  },
];

/** Landmarks by id. */
export const LANDMARKS_BY_ID: ReadonlyMap<string, Landmark> = new Map(LANDMARKS.map((landmark) => [landmark.id, landmark]));

/** The landmark with this id; throws for an unknown id (ids are code, not user input). */
export function landmarkById(id: string): Landmark {
  const landmark = LANDMARKS_BY_ID.get(id);
  if (landmark === undefined) {
    throw new Error(`Unknown landmark id "${id}".`);
  }
  return landmark;
}
