/**
 * The 50 landmarks (src/data/landmarks.ts) as gazetteer places, with the other names people
 * type for them. Names joined with " / " or followed by a part in brackets are also split
 * ("Big Ben / Westminster" is found by "Big Ben" and by "Westminster").
 */
import { LANDMARKS, type Landmark } from '../landmarks';
import type { GazetteerLandmark } from './types';

/** Other common names, by landmark id. */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  'statue-of-liberty': ['Lady Liberty', 'Liberty Island'],
  'golden-gate-bridge': ['Golden Gate'],
  'christ-the-redeemer': ['Cristo Redentor', 'Corcovado'],
  'iguazu-falls': ['Iguaçu Falls', 'Iguassu Falls', 'Cataratas del Iguazú'],
  'chichen-itza': ['El Castillo', 'Kukulcán'],
  'big-ben-westminster': ['Elizabeth Tower', 'Houses of Parliament', 'Palace of Westminster'],
  colosseum: ['Colosseo', 'Coliseum', 'Flavian Amphitheatre'],
  'st-peters-basilica': ['Saint Peter’s Basilica', 'Basilica di San Pietro', 'Vatican'],
  'leaning-tower-of-pisa': ['Tower of Pisa', 'Torre di Pisa'],
  'venice-st-marks': ['St Mark’s Square', 'Piazza San Marco', 'San Marco'],
  acropolis: ['Parthenon'],
  'brandenburg-gate': ['Brandenburger Tor'],
  'neuschwanstein-castle': ['Schloss Neuschwanstein'],
  matterhorn: ['Cervino', 'Mont Cervin'],
  'st-basils-red-square': ['Saint Basil’s Cathedral', 'Kremlin'],
  'hagia-sophia': ['Ayasofya', 'Aya Sofya'],
  'pyramids-of-giza': ['Giza Pyramids', 'Great Pyramid', 'Sphinx'],
  'jerusalem-old-city': ['Old City of Jerusalem', 'Western Wall', 'Dome of the Rock'],
  'victoria-falls': ['Mosi-oa-Tunya'],
  'mount-everest': ['Everest', 'Chomolungma', 'Sagarmatha'],
  'great-wall-mutianyu': ['Great Wall of China'],
  'forbidden-city': ['Palace Museum'],
  'mount-fuji': ['Fujisan', 'Fuji'],
  'petronas-towers': ['Petronas Twin Towers', 'KLCC'],
  'sydney-opera-house': ['Opera House'],
  uluru: ['Ayers Rock'],
};

/** "Big Ben / Westminster" -> ["Big Ben", "Westminster"]; "Great Wall (Mutianyu)" -> ["Great Wall", "Mutianyu"]. */
export function nameParts(name: string): string[] {
  const parts = name
    .split(/\s*\/\s*|\s*[()]\s*|,\s*/)
    .map((part) => part.trim())
    .filter((part) => part !== '' && part !== name);
  return parts.length > 1 ? parts : [];
}

export function landmarkPlace(landmark: Landmark): GazetteerLandmark {
  return {
    kind: 'landmark',
    id: landmark.id,
    name: landmark.name,
    altNames: [...nameParts(landmark.name), ...(ALIASES[landmark.id] ?? [])],
    country: landmark.country,
    latDeg: landmark.latDeg,
    lonDeg: landmark.lonDeg,
    description: landmark.description,
    suggestedHeadingDeg: landmark.suggestedView?.headingDeg,
  };
}

/** All 50 landmarks as gazetteer places, in the order of src/data/landmarks.ts. */
export const LANDMARK_PLACES: readonly GazetteerLandmark[] = LANDMARKS.map(landmarkPlace);
