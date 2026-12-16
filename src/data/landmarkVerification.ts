/**
 * The verification record of the 50 landmark coordinates (the owner: "Verify every coordinate
 * by geocoding and by looking at the result; fix any that are off").
 *
 * Per landmark: the owner's coordinate, what three independent open-data lookups say
 * (OpenStreetMap Nominatim and Photon geocoding by name, and the OpenStreetMap feature itself
 * in the OpenFreeMap vector tiles the game streams), what the live in-app screenshots showed
 * (top-down and oblique, real imagery, terrain and OSM buildings, a marker on the point), the
 * verdict and, where the coordinate was moved, the new one and why.
 *
 * Measured by `scripts/verify-landmarks.ts` (rerunnable; it compares fresh lookups with this
 * record), looked at by hand. Distances are from the owner's coordinate, metres.
 */

export interface GeoPoint {
  latDeg: number;
  lonDeg: number;
}

/** One lookup result. */
export interface GeoMatch extends GeoPoint {
  /** Name as the service returned it. */
  name: string;
  /** Feature kind: OSM key=value (geocoders) or tile layer/class (OSM tiles). */
  what: string;
  /** Distance from the owner's coordinate, metres. */
  distanceM: number;
}

/**
 * 'on-landmark'  the coordinate is on the structure or natural feature (kept);
 * 'viewpoint'    a large area (a canyon, a strip, a harbour, a wall): the coordinate is a
 *                sensible point to look at it from or fly to (kept);
 * 'fixed'        the coordinate was off and was moved to `fixed`.
 */
export type LandmarkVerdict = 'on-landmark' | 'viewpoint' | 'fixed';

export interface LandmarkVerification {
  /** The owner's coordinate, as listed. */
  given: GeoPoint;
  /** Top Nominatim result for the landmark's name (null: nothing found). */
  nominatim: GeoMatch | null;
  /** Top Photon result. */
  photon: GeoMatch | null;
  /** The OpenStreetMap feature itself (the named POI, peak, area or line) in the vector tiles. */
  osm: GeoMatch | null;
  /** What the live screenshots at the coordinate showed. */
  looked: string;
  verdict: LandmarkVerdict;
  /** The coordinate now in src/data/landmarks.ts, when the verdict is 'fixed'. */
  fixed?: GeoPoint;
  /** Why the coordinate was kept despite a distant lookup, or why and how it was moved. */
  note: string;
}

export const LANDMARK_VERIFICATION_DATE = '2026-12-15';

export const LANDMARK_VERIFICATION: Readonly<Record<string, LandmarkVerification>> = {
  'empire-state-building': {
    given: { latDeg: 40.7484, lonDeg: -73.9857 },
    nominatim: { name: 'Empire State Building, 350, 5th Avenue, Koreatown, Manhattan Community Board 5', what: 'office=yes', latDeg: 40.7484421, lonDeg: -73.9856589, distanceM: 6 },
    photon: { name: 'Empire State Building, New York, United States', what: 'office=yes', latDeg: 40.7484421, lonDeg: -73.9856589, distanceM: 6 },
    osm: { name: 'Empire State Building', what: 'poi/attraction/attraction', latDeg: 40.7484437, lonDeg: -73.9856565, distanceM: 6 },
    looked: 'Top: on the Empire State Building footprint. Oblique: the tower model with its spire under the marker.',
    verdict: 'on-landmark',
    note: 'All three lookups within 6 m; inside the OSM footprint (render height 444 m).',
  },
  'statue-of-liberty': {
    given: { latDeg: 40.6892, lonDeg: -74.0445 },
    nominatim: { name: 'Statue of Liberty, Flagpole Plaza, Manhattan Community Board 1, Manhattan, New Y', what: 'building=yes', latDeg: 40.6892532, lonDeg: -74.0445482, distanceM: 7 },
    photon: { name: 'Statue of Liberty, New York, United States', what: 'tourism=attraction', latDeg: 40.6892532, lonDeg: -74.0445482, distanceM: 7 },
    osm: { name: 'Statue of Liberty', what: 'poi/attraction/viewpoint', latDeg: 40.6892456, lonDeg: -74.0445364, distanceM: 6 },
    looked: 'Top: on the statue in the middle of the star-shaped Fort Wood on Liberty Island. Oblique: the statue model on its pedestal.',
    verdict: 'on-landmark',
    note: 'All lookups within 7 m.',
  },
  'golden-gate-bridge': {
    given: { latDeg: 37.8199, lonDeg: -122.4783 },
    nominatim: { name: 'Golden Gate Bridge, San Francisco, California, 24129, United States', what: 'bridge=yes', latDeg: 37.8166502, lonDeg: -122.4782518, distanceM: 361 },
    photon: { name: 'Golden Gate Bridge, San Francisco, United States', what: 'highway=motorway', latDeg: 37.80789, lonDeg: -122.4764175, distanceM: 1346 },
    osm: { name: 'Golden Gate Bridge', what: 'poi/attraction/attraction', latDeg: 37.8182937, lonDeg: -122.4783862, distanceM: 179 },
    looked: 'Top and oblique: on the bridge deck at mid-span between the two towers.',
    verdict: 'on-landmark',
    note: 'The point is mid-span. Nominatim (361 m) gives the centroid of the bridge polygon, which runs on over the southern approach; Photon\'s top hit (1346 m) is the motorway at the toll plaza; the OSM attraction point is 179 m north on the deck.',
  },
  'grand-canyon': {
    given: { latDeg: 36.1069, lonDeg: -112.1129 },
    nominatim: { name: 'Grand Canyon, Coconino County, Arizona, United States', what: 'natural=valley', latDeg: 36.0980405, lonDeg: -112.0962787, distanceM: 1789 },
    photon: { name: 'Grand Canyon, United States', what: 'natural=valley', latDeg: 36.0980405, lonDeg: -112.0962787, distanceM: 1789 },
    osm: { name: 'Grand Canyon National Park', what: 'park/national_park (area centroid)', latDeg: 36.111252, lonDeg: -112.1154785, distanceM: 537 },
    looked: 'Top: inside the canyon just north of the Colorado River by Phantom Ranch / Bright Angel Canyon; oblique: canyon walls all round, both rims in view.',
    verdict: 'viewpoint',
    note: 'A 446 km canyon has no single point. Nominatim\'s valley node is 1.8 km ESE, the national park centroid 537 m; the point is in the inner gorge between the South Rim village and the North Rim, a good place to fly into.',
  },
  'hollywood-sign': {
    given: { latDeg: 34.1341, lonDeg: -118.3215 },
    nominatim: { name: 'Hollywood Sign, Mount Lee Drive, Los Feliz Neighborhood Council District, Los An', what: 'tourism=attraction', latDeg: 34.1340991, lonDeg: -118.321652, distanceM: 14 },
    photon: { name: 'Hollywood Sign, Los Angeles, United States', what: 'tourism=attraction', latDeg: 34.1340991, lonDeg: -118.321652, distanceM: 14 },
    osm: { name: 'Hollywood Sign', what: 'poi/attraction/attraction', latDeg: 34.1340977, lonDeg: -118.3216542, distanceM: 14 },
    looked: 'On the south slope of Mount Lee where the sign stands (the 14 m letters are thinner than the 10 m imagery shows).',
    verdict: 'on-landmark',
    note: 'All lookups within 14 m.',
  },
  'las-vegas-strip': {
    given: { latDeg: 36.1147, lonDeg: -115.1728 },
    nominatim: { name: 'Las Vegas Strip, South Rancho Drive, Rancho Oakey, Las Vegas, Clark County, Neva', what: 'tourism=attraction', latDeg: 36.1194215, lonDeg: -115.1742536, distanceM: 541 },
    photon: { name: 'Las Vegas Strip, Paradise, United States', what: 'tourism=attraction', latDeg: 36.1194215, lonDeg: -115.1742536, distanceM: 541 },
    osm: { name: 'Las Vegas Boulevard Overpass', what: 'transportation_name/path/footway (nearest point of line)', latDeg: 36.1151528, lonDeg: -115.1726389, distanceM: 52 },
    looked: 'On Las Vegas Boulevard at Flamingo Road, Bellagio\'s lake just south-west, Caesars Palace west: the middle of the Strip.',
    verdict: 'viewpoint',
    note: 'The Strip is a 6.8 km boulevard. The point is on it, 52 m from the OSM Las Vegas Boulevard Overpass footbridge; the Las Vegas Strip POI of Nominatim/Photon is 541 m north.',
  },
  'niagara-falls': {
    given: { latDeg: 43.0799, lonDeg: -79.0747 },
    nominatim: { name: 'Horseshoe Falls, Chippawa, Niagara Falls, Niagara Region, Ontario, Canada', what: 'waterway=waterfall', latDeg: 43.0784134, lonDeg: -79.0743266, distanceM: 168 },
    photon: { name: 'Horseshoe Falls, Niagara Falls, Canada', what: 'waterway=waterfall', latDeg: 43.0784134, lonDeg: -79.0743266, distanceM: 168 },
    osm: { name: 'Horseshoe Falls', what: 'poi/bus/bus_stop', latDeg: 43.0806394, lonDeg: -79.0729058, distanceM: 167 },
    looked: 'Top: on the crest of the Horseshoe Falls (white water under the marker), Goat Island to the east; oblique: the falls and gorge.',
    verdict: 'on-landmark',
    note: 'The Horseshoe crest is about 790 m long; Nominatim, Photon and the OSM feature all give its centre point 167-168 m away. The point is on the crest.',
  },
  'cn-tower': {
    given: { latDeg: 43.6426, lonDeg: -79.3871 },
    nominatim: { name: 'CN Tower, 290, Bremner Boulevard, Harbourfront-CityPlace, Downtown, Spadina—Fort', what: 'man_made=tower', latDeg: 43.6425637, lonDeg: -79.3870872, distanceM: 4 },
    photon: { name: 'CN Tower, Toronto, Canada', what: 'man_made=tower', latDeg: 43.6425637, lonDeg: -79.3870872, distanceM: 4 },
    osm: { name: 'CN Tower', what: 'poi/attraction/attraction', latDeg: 43.6425623, lonDeg: -79.387089, distanceM: 4 },
    looked: 'On the CN Tower base ring (OSM footprint); oblique: the tower model.',
    verdict: 'on-landmark',
    note: 'All lookups within 4 m.',
  },
  'chichen-itza': {
    given: { latDeg: 20.6843, lonDeg: -88.5678 },
    nominatim: { name: 'Chichen-Itza, Carretera Mérida - Puerto Juárez, San Felipe Nuevo, Tinum, Yucatán', what: 'leisure=nature_reserve', latDeg: 20.6828763, lonDeg: -88.5687185, distanceM: 185 },
    photon: { name: 'Chichén Itzá, Guadalupe, Mexico', what: 'highway=residential', latDeg: 25.6812625, lonDeg: -100.2077524, distanceM: 1312325 },
    osm: { name: 'Templo de Kukulkán', what: 'poi/castle/ruins', latDeg: 20.6829893, lonDeg: -88.5686392, distanceM: 170 },
    looked: 'Top: the owner\'s point is on the northern edge of the cleared Great Plaza, where the causeway to the Sacred Cenote leaves it, about 170 m north-east of El Castillo; oblique: the pyramid south-west of the marker.',
    verdict: 'fixed',
    fixed: { latDeg: 20.68299, lonDeg: -88.56864 },
    note: 'Moved 170 m onto El Castillo (Templo de Kukulkán), the OSM ruins point, the pyramid the description names. Nominatim/Photon\'s Chichen-Itza reserve point is 15 m from it. Photon\'s top hit for "Chichén Itzá" is a street of that name in Guadalupe, Nuevo León (1312 km) and is ignored.',
  },
  'christ-the-redeemer': {
    given: { latDeg: -22.9519, lonDeg: -43.2105 },
    nominatim: { name: 'Christ the Redeemer, Estrada do Corcovado, Santa Teresa, Rio de Janeiro, Southea', what: 'tourism=attraction', latDeg: -22.9519173, lonDeg: -43.2104585, distanceM: 5 },
    photon: { name: 'Christ the Redeemer, Rio de Janeiro, Brazil', what: 'tourism=attraction', latDeg: -22.9519173, lonDeg: -43.2104585, distanceM: 5 },
    osm: { name: 'Cristo Redentor', what: 'poi/attraction/attraction', latDeg: -22.9519175, lonDeg: -43.210457, distanceM: 5 },
    looked: 'On the Corcovado summit platform; oblique: the statue model on the peak.',
    verdict: 'on-landmark',
    note: 'All lookups within 5 m.',
  },
  'machu-picchu': {
    given: { latDeg: -13.1631, lonDeg: -72.545 },
    nominatim: { name: 'Machu Picchu, Carretera Hiram Bingham, Machupicchu Town, Machupicchu, Province o', what: 'tourism=attraction', latDeg: -13.164341, lonDeg: -72.5450094, distanceM: 138 },
    photon: { name: 'Machu Picchu, Machupicchu, Peru', what: 'tourism=attraction', latDeg: -13.164341, lonDeg: -72.5450094, distanceM: 138 },
    osm: { name: 'Ciudadela de Machu Picchu', what: 'park/historic (area centroid)', latDeg: -13.1641438, lonDeg: -72.5452259, distanceM: 119 },
    looked: 'On the ruins (OSM building ruins) on the saddle between Machu Picchu and Huayna Picchu.',
    verdict: 'on-landmark',
    note: 'The citadel area\'s OSM point is 119 m, Nominatim\'s 138 m; the point is inside the ruins.',
  },
  'iguazu-falls': {
    given: { latDeg: -25.6953, lonDeg: -54.4367 },
    nominatim: { name: 'Garganta del Diablo, Puerto Iguazú, Departamento Iguazú, Misiones, Argentina', what: 'natural=cliff', latDeg: -25.6959046, lonDeg: -54.4370101, distanceM: 74 },
    photon: { name: 'Garganta del Diablo, Puerto Iguazú, Argentina', what: 'natural=cliff', latDeg: -25.6959046, lonDeg: -54.4370101, distanceM: 74 },
    osm: { name: 'Garganta del Diablo', what: 'poi/attraction/attraction', latDeg: -25.6955917, lonDeg: -54.4363385, distanceM: 49 },
    looked: 'On the Garganta del Diablo (the spray and the horseshoe of the main falls).',
    verdict: 'on-landmark',
    note: 'Garganta del Diablo: OSM 49 m, Nominatim/Photon 74 m.',
  },
  'eiffel-tower': {
    given: { latDeg: 48.8584, lonDeg: 2.2945 },
    nominatim: { name: 'Eiffel Tower, 5, Avenue Anatole France, Quartier du Gros-Caillou, 7th Arrondisse', what: 'man_made=tower', latDeg: 48.8582599, lonDeg: 2.2945006, distanceM: 16 },
    photon: { name: 'Champ de Mars - Tour Eiffel, Paris, France', what: 'railway=stop', latDeg: 48.8560689, lonDeg: 2.2895347, distanceM: 446 },
    osm: { name: 'Tour Eiffel', what: 'poi/monument/monument', latDeg: 48.8582599, lonDeg: 2.2945011, distanceM: 16 },
    looked: 'On the centre of the tower; oblique: our Eiffel model between the Champ de Mars and the Seine.',
    verdict: 'on-landmark',
    note: 'Nominatim and OSM 16 m. Photon\'s top hit is the Champ de Mars - Tour Eiffel RER station (446 m).',
  },
  'big-ben-westminster': {
    given: { latDeg: 51.5007, lonDeg: -0.1246 },
    nominatim: { name: 'Elizabeth Tower, Bridge Street, Westminster, Millbank, City of Westminster, Grea', what: 'tourism=attraction', latDeg: 51.5006944, lonDeg: -0.1245749, distanceM: 2 },
    photon: { name: 'Elizabeth Tower, London, United Kingdom', what: 'tourism=attraction', latDeg: 51.5006944, lonDeg: -0.1245749, distanceM: 2 },
    osm: { name: 'Elizabeth Tower', what: 'poi/attraction/attraction', latDeg: 51.5006953, lonDeg: -0.1245725, distanceM: 2 },
    looked: 'On Elizabeth Tower at the north end of the Palace of Westminster by Westminster Bridge.',
    verdict: 'on-landmark',
    note: 'All lookups within 2 m (Elizabeth Tower).',
  },
  'tower-bridge': {
    given: { latDeg: 51.5055, lonDeg: -0.0754 },
    nominatim: { name: 'Tower Bridge, Horsleydown Old Stairs, Butler\'s Wharf, Bermondsey Village, Bermon', what: 'man_made=bridge', latDeg: 51.5055158, lonDeg: -0.0753665, distanceM: 3 },
    photon: { name: 'Tower Bridge, London, United Kingdom', what: 'man_made=bridge', latDeg: 51.5055158, lonDeg: -0.0753665, distanceM: 3 },
    osm: { name: 'Tower Bridge', what: 'poi/monument/monument', latDeg: 51.5055171, lonDeg: -0.0753647, distanceM: 3 },
    looked: 'On the bridge at its north tower over the Thames.',
    verdict: 'on-landmark',
    note: 'All lookups within 3 m.',
  },
  stonehenge: {
    given: { latDeg: 51.1789, lonDeg: -1.8262 },
    nominatim: { name: 'Stonehenge, A303, Amesbury, Wiltshire, England, SP4 7DE, United Kingdom', what: 'historic=archaeological_site', latDeg: 51.1788293, lonDeg: -1.826183, distanceM: 8 },
    photon: { name: 'Stonehenge, Shrewton, Wiltshire, United Kingdom', what: 'tourism=attraction', latDeg: 51.1788293, lonDeg: -1.826183, distanceM: 8 },
    osm: { name: 'Stonehenge', what: 'park/historic (area centroid)', latDeg: 51.1788469, lonDeg: -1.8261467, distanceM: 7 },
    looked: 'At the centre of the stone ring, the visitor path circling it.',
    verdict: 'on-landmark',
    note: 'All lookups within 8 m.',
  },
  'mont-saint-michel': {
    given: { latDeg: 48.6361, lonDeg: -1.5115 },
    nominatim: null,
    photon: { name: 'Mont Saint-Michel, Le Mont-Saint-Michel, France', what: 'place=islet', latDeg: 48.6359541, lonDeg: -1.51146, distanceM: 16 },
    osm: { name: 'Le Mont-Saint-Michel', what: 'place/village', latDeg: 48.6355249, lonDeg: -1.5102553, distanceM: 112 },
    looked: 'On the island rock with the abbey in the bay; oblique: the rock rising from the tidal flats.',
    verdict: 'on-landmark',
    note: 'Photon\'s islet 16 m, OSM village point 112 m (in the lower town). Nominatim found nothing for "Mont-Saint-Michel abbey".',
  },
  colosseum: {
    given: { latDeg: 41.8902, lonDeg: 12.4922 },
    nominatim: { name: 'Colosseum, Piazza del Colosseo, Celio, Municipio Roma I, Rome, Roma Capitale, La', what: 'historic=archaeological_site', latDeg: 41.8902572, lonDeg: 12.4923841, distanceM: 17 },
    photon: { name: 'Colosseum, Rome, Italy', what: 'highway=pedestrian', latDeg: 41.8909421, lonDeg: 12.491903, distanceM: 86 },
    osm: { name: 'Colosseo', what: 'park/historic (area centroid)', latDeg: 41.8902662, lonDeg: 12.4923463, distanceM: 14 },
    looked: 'Inside the ellipse of the amphitheatre (model).',
    verdict: 'on-landmark',
    note: 'Nominatim 17 m, OSM 14 m, Photon 86 m.',
  },
  'st-peters-basilica': {
    given: { latDeg: 41.9022, lonDeg: 12.4539 },
    nominatim: { name: 'Saint Peter\'s Basilica, Saint Peter\'s Square, Vatican City, 00120, Vatican City', what: 'amenity=place_of_worship', latDeg: 41.9021569, lonDeg: 12.4537105, distanceM: 16 },
    photon: { name: 'Saint Peter\'s Basilica, Vatican City', what: 'amenity=place_of_worship', latDeg: 41.9021569, lonDeg: 12.4537105, distanceM: 16 },
    osm: { name: 'Basilica di San Pietro', what: 'poi/place_of_worship/christian', latDeg: 41.9021573, lonDeg: 12.453711, distanceM: 16 },
    looked: 'On the nave between the dome and the facade.',
    verdict: 'on-landmark',
    note: 'All lookups within 16 m.',
  },
  'leaning-tower-of-pisa': {
    given: { latDeg: 43.723, lonDeg: 10.3966 },
    nominatim: { name: 'Leaning Tower of Pisa, Piazza del Duomo, Santa Maria, Gagno, Pisa, Tuscany, 5612', what: 'man_made=tower', latDeg: 43.7230159, lonDeg: 10.3966322, distanceM: 3 },
    photon: { name: 'Torre di Pisa, Milan, Italy', what: 'amenity=restaurant', latDeg: 45.4717374, lonDeg: 9.1845058, distanceM: 216838 },
    osm: { name: 'Torre di Pisa', what: 'poi/attraction/attraction', latDeg: 43.7230058, lonDeg: 10.3966337, distanceM: 3 },
    looked: 'On the tower, east of the cathedral on the Piazza dei Miracoli.',
    verdict: 'on-landmark',
    note: 'Nominatim and OSM 3 m. Photon\'s top hit is a "Torre di Pisa" in Milan (217 km) and is ignored.',
  },
  'venice-st-marks': {
    given: { latDeg: 45.4341, lonDeg: 12.3388 },
    nominatim: { name: 'St. Mark\'s Square, San Marco, Venezia-Murano-Burano, Lido, Venice, Venezia, Vene', what: 'place=square', latDeg: 45.4342571, lonDeg: 12.3386717, distanceM: 20 },
    photon: { name: 'St. Mark\'s Square, Venice, Italy', what: 'place=square', latDeg: 45.4342571, lonDeg: 12.3386717, distanceM: 20 },
    osm: { name: 'Piazza San Marco', what: 'poi/attraction/attraction', latDeg: 45.4342566, lonDeg: 12.3386711, distanceM: 20 },
    looked: 'On Piazza San Marco by the Bacino, the basilica east and the Campanile beside it.',
    verdict: 'on-landmark',
    note: 'All lookups 20 m (the square\'s centre).',
  },
  'sagrada-familia': {
    given: { latDeg: 41.4036, lonDeg: 2.1744 },
    nominatim: { name: 'Basilica of the Holy Family, Carrer de Mallorca, la Sagrada Família, l\'Eixample', what: 'amenity=place_of_worship', latDeg: 41.4035046, lonDeg: 2.1744283, distanceM: 11 },
    photon: { name: 'Sagrada Família, Barcelona, Spain', what: 'railway=stop', latDeg: 41.4039894, lonDeg: 2.1751243, distanceM: 74 },
    osm: { name: 'Basílica de la Sagrada Família', what: 'poi/place_of_worship/christian', latDeg: 41.4035032, lonDeg: 2.1744293, distanceM: 11 },
    looked: 'On the basilica.',
    verdict: 'on-landmark',
    note: 'Nominatim and OSM 11 m, Photon 74 m.',
  },
  acropolis: {
    given: { latDeg: 37.9715, lonDeg: 23.7267 },
    nominatim: { name: 'Acropolis, Περίπατος, Anafiotika, Πετράλωνα, 3rd District of Athens, Athens, Mun', what: 'historic=castle', latDeg: 37.9716894, lonDeg: 23.7263197, distanceM: 39 },
    photon: { name: 'Acropolis, Athens, Greece', what: 'historic=castle', latDeg: 37.9716894, lonDeg: 23.7263197, distanceM: 39 },
    osm: { name: 'Παρθενών', what: 'poi/attraction/attraction', latDeg: 37.9715041, lonDeg: 23.7266171, distanceM: 7 },
    looked: 'On the Acropolis plateau at the Parthenon.',
    verdict: 'on-landmark',
    note: 'OSM Parthenon 7 m, Nominatim/Photon Acropolis 39 m.',
  },
  'santorini-oia': {
    given: { latDeg: 36.4618, lonDeg: 25.3753 },
    nominatim: { name: 'Oia, Ia Municipal Unit, Municipality of Thira, Thira Regional Unit, South Aegean', what: 'place=village', latDeg: 36.4622122, lonDeg: 25.3757257, distanceM: 60 },
    photon: { name: 'Mr & Mrs White Oia - Santorini, Ia Municipal Unit, Greece', what: 'tourism=hotel', latDeg: 36.4606075, lonDeg: 25.3928544, distanceM: 1575 },
    osm: { name: 'Οία', what: 'place/village', latDeg: 36.4622103, lonDeg: 25.375725, distanceM: 59 },
    looked: 'On Oia village at the north-west tip of Thira: white houses along the caldera rim, the sea below.',
    verdict: 'on-landmark',
    note: 'Nominatim and OSM (Οία) 59-60 m. Photon\'s top hit is a hotel 1.6 km away.',
  },
  'brandenburg-gate': {
    given: { latDeg: 52.5163, lonDeg: 13.3777 },
    nominatim: { name: 'Brandenburg Gate, 1, Pariser Platz, Friedrich-Wilhelm-Stadt, Mitte, Berlin, 1011', what: 'historic=monument', latDeg: 52.5162699, lonDeg: 13.3777034, distanceM: 3 },
    photon: { name: 'Brandenburg Gate, Berlin, Germany', what: 'tourism=attraction', latDeg: 52.5162699, lonDeg: 13.3777034, distanceM: 3 },
    osm: { name: 'Brandenburger Tor', what: 'poi/monument/monument', latDeg: 52.5162698, lonDeg: 13.3777052, distanceM: 3 },
    looked: 'At the west end of Pariser Platz where the street meets the Tiergarten; the Reichstag dome 300 m north-north-west.',
    verdict: 'on-landmark',
    note: 'All lookups within 3 m.',
  },
  'neuschwanstein-castle': {
    given: { latDeg: 47.5576, lonDeg: 10.7498 },
    nominatim: { name: 'Neuschwanstein Castle, Neuschwansteinstraße, Hohenschwangau, Schwangau, Landkrei', what: 'tourism=attraction', latDeg: 47.5575522, lonDeg: 10.7496959, distanceM: 9 },
    photon: { name: 'Schloss Neuschwanstein, Nesselwang, Germany', what: 'information=board', latDeg: 47.5968898, lonDeg: 10.5002882, distanceM: 19219 },
    osm: { name: 'Schloss Neuschwanstein', what: 'poi/castle/castle', latDeg: 47.5575522, lonDeg: 10.7496983, distanceM: 9 },
    looked: 'On the castle (OSM building extrusions) on its spur above Hohenschwangau, the Alpsee and the plain to the north.',
    verdict: 'on-landmark',
    note: 'Nominatim and OSM 9 m. Photon\'s top hit is a place of that name in Nesselwang (19 km).',
  },
  matterhorn: {
    given: { latDeg: 45.9763, lonDeg: 7.6586 },
    nominatim: { name: 'Matterhorn, Zermatt, Visp, Oberwallis, Valais/Wallis, 3920, Switzerland', what: 'natural=peak', latDeg: 45.9764263, lonDeg: 7.6586024, distanceM: 14 },
    photon: { name: 'Matterhorn, Valtournenche, Italy', what: 'natural=peak', latDeg: 45.9764263, lonDeg: 7.6586024, distanceM: 14 },
    osm: { name: 'Matterhorn', what: 'mountain_peak/peak', latDeg: 45.9764277, lonDeg: 7.6586026, distanceM: 14 },
    looked: 'On the summit pyramid; oblique: the peak under the marker with the ridges falling away.',
    verdict: 'on-landmark',
    note: 'All lookups 14 m (the summit).',
  },
  'st-basils-red-square': {
    given: { latDeg: 55.7525, lonDeg: 37.6231 },
    nominatim: { name: 'Saint Basil\'s Cathedral, 2, Red Square, Kitay-gorod, 2, Tverskoy District, Mosco', what: 'amenity=place_of_worship', latDeg: 55.7524736, lonDeg: 37.6231624, distanceM: 5 },
    photon: { name: 'Saint Basil\'s Cathedral, Moscow, Russia', what: 'amenity=place_of_worship', latDeg: 55.7524736, lonDeg: 37.6231624, distanceM: 5 },
    osm: { name: 'Saint Basil\'s Cathedral', what: 'poi/place_of_worship/christian', latDeg: 55.7524743, lonDeg: 37.6231635, distanceM: 5 },
    looked: 'On the cathedral (model) at the south end of Red Square by the Kremlin wall corner.',
    verdict: 'on-landmark',
    note: 'All lookups within 5 m.',
  },
  'hagia-sophia': {
    given: { latDeg: 41.0086, lonDeg: 28.9802 },
    nominatim: { name: 'Hagia Sophia, 1, Ayasofya Meydanı, Cankurtaran Mahallesi, Istanbul, Fatih, Istan', what: 'amenity=place_of_worship', latDeg: 41.0085149, lonDeg: 28.9799907, distanceM: 20 },
    photon: { name: 'Hagia Sophia, Fatih, Turkey', what: 'amenity=place_of_worship', latDeg: 41.0085046, lonDeg: 28.9800112, distanceM: 19 },
    osm: { name: 'Ayasofya', what: 'poi/place_of_worship/muslim', latDeg: 41.0085038, lonDeg: 28.9800131, distanceM: 19 },
    looked: 'On the domed building (model); the Blue Mosque south-west.',
    verdict: 'on-landmark',
    note: 'All lookups within 20 m.',
  },
  'pyramids-of-giza': {
    given: { latDeg: 29.9792, lonDeg: 31.1342 },
    nominatim: { name: 'Great Pyramid of Giza, Abou Al Houl Al Syahi Street, Kafr Nassar, Nazlet al Batr', what: 'historic=tomb', latDeg: 29.9791647, lonDeg: 31.1342133, distanceM: 4 },
    photon: { name: 'Great Pyramid of Giza, Giza, Egypt', what: 'tourism=attraction', latDeg: 29.9791647, lonDeg: 31.1342133, distanceM: 4 },
    osm: { name: 'هرم خوفو', what: 'poi/attraction/attraction', latDeg: 29.97917, lonDeg: 31.1342132, distanceM: 4 },
    looked: 'On the Great Pyramid (Khufu); Khafre and Menkaure to the south-west.',
    verdict: 'on-landmark',
    note: 'All lookups within 4 m.',
  },
  petra: {
    given: { latDeg: 30.3285, lonDeg: 35.4444 },
    nominatim: { name: 'The Treasury (Al-Khazneh), As-Siq, Wadi Musa, Petra Sub-District, Petra District', what: 'building=yes', latDeg: 30.3220755, lonDeg: 35.4515251, distanceM: 989 },
    photon: { name: 'The Treasury (Al-Khazneh), Wadi Musa, Jordan', what: 'historic=tomb', latDeg: 30.3220755, lonDeg: 35.4515251, distanceM: 989 },
    osm: { name: 'Al-Khazneh', what: 'poi/attraction/attraction', latDeg: 30.3220771, lonDeg: 35.4515237, distanceM: 989 },
    looked:
      'At the owner\'s point: the open basin of the ancient city centre (a few OSM buildings, the wadi running through), sandstone ridges all round; ' +
      'nothing carved is visible, and the Treasury is 989 m away behind the ridges, out of any view of the point. At the Treasury: the facade ' +
      'in its cliff at the end of the Siq, the forecourt, the Siq walls and the Outer Siq leaving to the north-north-west.',
    verdict: 'fixed',
    fixed: { latDeg: 30.32208, lonDeg: 35.45152 },
    note:
      'Moved 988 m onto the Treasury (Al-Khazneh), the facade the name and the description ("carved into rose-red sandstone cliffs, reached ' +
      'through the Siq") mean: Nominatim and Photon both answer it (OSM building / historic=tomb, 30.3220755, 35.4515251) and the OSM tiles ' +
      'have its point within 1 m of there. The owner\'s point is the city centre (OSM Petra Pool and Garden Complex 135 m), from which no carved ' +
      'facade can be seen. The Monastery (Ad Deir) stays modelled where it is, 2.67 km north-west of the Treasury.',
  },
  'jerusalem-old-city': {
    given: { latDeg: 31.778, lonDeg: 35.2354 },
    nominatim: { name: 'Old City, Jerusalem, Jerusalem Subdistrict, Jerusalem District, Israel', what: 'boundary=administrative', latDeg: 31.7782872, lonDeg: 35.2319526, distanceM: 327 },
    photon: { name: 'Jewish Quarter, Jerusalem, Israel', what: 'place=neighbourhood', latDeg: 31.7753539, lonDeg: 35.2317629, distanceM: 453 },
    osm: { name: 'העיר העתיקה בירושלים וחומותיה', what: 'park/World Heritage Convention (area centroid)', latDeg: 31.7781461, lonDeg: 35.2321681, distanceM: 306 },
    looked: 'On the Temple Mount platform at the Dome of the Rock, inside the city walls.',
    verdict: 'on-landmark',
    note: 'Nominatim\'s second result for the query is the Dome of the Rock, 10 m. Its top result and the OSM World Heritage area are the walled city\'s centroids (306-327 m west); kept on the Dome.',
  },
  'burj-khalifa': {
    given: { latDeg: 25.1972, lonDeg: 55.2744 },
    nominatim: { name: 'Burj Khalifa, 1, Sheikh Mohammed bin Rashid Boulevard, Burj Khalifa, Downtown Du', what: 'tourism=attraction', latDeg: 25.1970336, lonDeg: 55.2741329, distanceM: 33 },
    photon: { name: 'Burj Khalifa, Dubai, United Arab Emirates', what: 'building=yes', latDeg: 25.1970336, lonDeg: 55.2741329, distanceM: 33 },
    osm: { name: 'برج خليفة', what: 'poi/attraction/attraction', latDeg: 25.1970343, lonDeg: 55.2741319, distanceM: 33 },
    looked: 'On the tower\'s base beside the Dubai Fountain lake; oblique: the 828 m tower (OSM extrusion) under the marker.',
    verdict: 'on-landmark',
    note: 'All lookups within 33 m; inside the OSM footprint (render height 597 m).',
  },
  'palm-jumeirah': {
    given: { latDeg: 25.1124, lonDeg: 55.139 },
    nominatim: { name: 'Palm Jumeirah, Dubai Emirate, United Arab Emirates', what: 'place=suburb', latDeg: 25.1173273, lonDeg: 55.1350965, distanceM: 674 },
    photon: { name: 'Palm Jumeirah, Dubai, United Arab Emirates', what: 'place=island', latDeg: 25.1001902, lonDeg: 55.118535, distanceM: 2468 },
    osm: { name: 'Palm Jumeirah Road', what: 'transportation_name/secondary (nearest point of line)', latDeg: 25.112497, lonDeg: 55.1388252, distanceM: 21 },
    looked: 'On the trunk at the base of the fronds; the raised island (missing from the elevation data, restored by terrain zones) is now visible around it.',
    verdict: 'viewpoint',
    note: 'A 5 km island. The point is on the trunk road (OSM Palm Jumeirah Road 21 m); Nominatim\'s suburb point is 674 m, Photon\'s island centroid 2.5 km out in the fronds.',
  },
  'table-mountain': {
    given: { latDeg: -33.9628, lonDeg: 18.4098 },
    nominatim: null,
    photon: { name: 'Table Mountain (Maclear\'s beacon), Cape Town, South Africa', what: 'natural=peak', latDeg: -33.966832, lonDeg: 18.4255552, distanceM: 1521 },
    osm: { name: 'Table Mountain', what: 'mountain_peak/cliff (nearest point of line)', latDeg: -33.9612036, lonDeg: 18.4072173, distanceM: 297 },
    looked: 'On the plateau (in-game ground 1066 m above sea level), the city below to the north; oblique: the flat top and its cliffs.',
    verdict: 'on-landmark',
    note: 'The plateau is 3 km long. The point is on it, 297 m from the OSM cliff line and 870 m from the upper cable station; Photon\'s Maclear\'s Beacon (the highest point) is 1.5 km east. Nominatim found nothing for "Maclear\'s Beacon".',
  },
  'victoria-falls': {
    given: { latDeg: -17.9243, lonDeg: 25.8572 },
    nominatim: null,
    photon: { name: 'Zambezi, Zimbabwe', what: 'waterway=river', latDeg: -17.9111312, lonDeg: 25.8454811, distanceM: 1919 },
    osm: { name: 'Victoria Falls', what: 'mountain_peak/cliff (nearest point of line)', latDeg: -17.924613, lonDeg: 25.8571923, distanceM: 35 },
    looked: 'On the lip of the falls: the white spray line across the Zambezi with the gorge below.',
    verdict: 'on-landmark',
    note: 'OSM Victoria Falls 35 m. Nominatim found nothing; Photon\'s top hit is the Zambezi river (1.9 km).',
  },
  'taj-mahal': {
    given: { latDeg: 27.1751, lonDeg: 78.0421 },
    nominatim: { name: 'Taj Mahal, Taj East Gate Road, Taj Ganj, Agra, Uttar Pradesh, 282004, India', what: 'historic=tomb', latDeg: 27.1750075, lonDeg: 78.0421013, distanceM: 10 },
    photon: { name: 'Taj Mahal, Agra, India', what: 'historic=tomb', latDeg: 27.1750075, lonDeg: 78.0421013, distanceM: 10 },
    osm: { name: 'Taj Mahal', what: 'poi/attraction/attraction', latDeg: 27.1750088, lonDeg: 78.0421007, distanceM: 10 },
    looked: 'On the mausoleum (model) with the Yamuna to the north.',
    verdict: 'on-landmark',
    note: 'All lookups 10 m.',
  },
  'gateway-of-india': {
    given: { latDeg: 18.922, lonDeg: 72.8347 },
    nominatim: { name: 'Gateway of India, Apollo Bandar, Koli Nagar, A Ward, Mumbai Zone 1, Mumbai, Mumb', what: 'building=yes', latDeg: 18.9219661, lonDeg: 72.8345657, distanceM: 15 },
    photon: { name: 'Gateway of India, Mumbai, India', what: 'building=yes', latDeg: 18.9219661, lonDeg: 72.8345657, distanceM: 15 },
    osm: { name: 'Gateway of India - गेटवे ऑफ इंडिया', what: 'poi/monument/monument', latDeg: 18.9219675, lonDeg: 72.834565, distanceM: 15 },
    looked: 'On the small gateway (model) at the Apollo Bunder waterfront.',
    verdict: 'on-landmark',
    note: 'All lookups 15 m.',
  },
  'mount-everest': {
    given: { latDeg: 27.9881, lonDeg: 86.925 },
    nominatim: { name: 'Mount Everest, Khumbu Pasang Lhamu, Solukhumbu, Koshi Province, Nepal', what: 'natural=peak', latDeg: 27.9880614, lonDeg: 86.92521, distanceM: 21 },
    photon: { name: 'Mount Everest, Khumbu Pasang Lhamu, Nepal', what: 'natural=peak', latDeg: 27.9880614, lonDeg: 86.92521, distanceM: 21 },
    osm: { name: '珠穆朗玛峰 ཇོ་མོ་གླང་མ། सगरमाथा', what: 'mountain_peak/peak', latDeg: 27.9880635, lonDeg: 86.9252121, distanceM: 21 },
    looked: 'Top: snow all round (the 10 m imagery is washed out); oblique: the summit pyramid under the marker. The elevation data peaks at 8740 m within 100 m of the point.',
    verdict: 'on-landmark',
    note: 'All lookups 21 m (the summit).',
  },
  'great-wall-mutianyu': {
    given: { latDeg: 40.4319, lonDeg: 116.5704 },
    nominatim: { name: 'Mutianyu Great Wall, Bohai, Huairou District, Beijing, 101405, China', what: 'leisure=nature_reserve', latDeg: 40.4345154, lonDeg: 116.5605754, distanceM: 881 },
    photon: { name: 'Mutianyu Great Wall, Beijing, China', what: 'leisure=nature_reserve', latDeg: 40.4345154, lonDeg: 116.5605754, distanceM: 881 },
    osm: { name: '慕田峪长城', what: 'transportation_name/path/footway (nearest point of line)', latDeg: 40.4290721, lonDeg: 116.5681762, distanceM: 366 },
    looked: 'Top: the owner\'s point is on a forested slope; the wall\'s watchtowers (OSM extrusions) run along the ridge 300-400 m to the south-west. Oblique: the wall line south-west of the marker.',
    verdict: 'fixed',
    fixed: { latDeg: 40.42907, lonDeg: 116.56818 },
    note: 'Moved 367 m onto the wall: the nearest point of the OSM way 慕田峪长城 (the restored wall walk). Nominatim/Photon give the scenic area\'s point 881 m west.',
  },
  'forbidden-city': {
    given: { latDeg: 39.9163, lonDeg: 116.3972 },
    nominatim: { name: 'Forbidden City, 首都功能核心区, Dongcheng District, Beijing, 100010, China', what: 'boundary=historic', latDeg: 39.9172757, lonDeg: 116.3907694, distanceM: 559 },
    photon: { name: 'Forbidden City, Beijing, China', what: 'boundary=historic', latDeg: 39.9172757, lonDeg: 116.3907694, distanceM: 559 },
    osm: { name: '故宫', what: 'poi/castle/castle', latDeg: 39.9172742, lonDeg: 116.3907695, distanceM: 559 },
    looked: 'Top: the owner\'s point is about 110 m east of the palace\'s east moat, outside the walls, among the houses east of Donghuamen; the walled palace is to the west.',
    verdict: 'fixed',
    fixed: { latDeg: 39.91727, lonDeg: 116.39077 },
    note: 'Moved 559 m onto the palace\'s central axis: the OSM 故宫 point, which is also Nominatim\'s and Photon\'s Forbidden City (the historic boundary). The OSM feature 138 m from the old point was a hotel named after it.',
  },
  'shanghai-bund': {
    given: { latDeg: 31.2397, lonDeg: 121.4998 },
    nominatim: { name: 'Oriental Pearl Tower, 1, Century Avenue, Lujiazui, Lujiazui Subdistrict, Pudong', what: 'building=yes', latDeg: 31.2419464, lonDeg: 121.4952604, distanceM: 499 },
    photon: { name: 'Oriental Pearl Tower, Pudong, China', what: 'building=yes', latDeg: 31.2419464, lonDeg: 121.4952604, distanceM: 499 },
    osm: { name: '东方明珠广播电视塔', what: 'poi/bus/bus_stop', latDeg: 31.2415312, lonDeg: 121.4967299, distanceM: 356 },
    looked: 'Top: the owner\'s point is in the Lujiazui Central Green about 470 m east-south-east of the Oriental Pearl Tower, on neither the tower nor the Bund (on the west bank, 1 km away). Oblique: the tower among the Lujiazui towers north-west of the marker.',
    verdict: 'fixed',
    fixed: { latDeg: 31.24195, lonDeg: 121.49526 },
    note: 'Moved 499 m onto the Oriental Pearl Tower: the OSM building returned by Nominatim and Photon. The suggested view looks across the river from above the Bund, so both are in view.',
  },
  'victoria-harbour': {
    given: { latDeg: 22.2934, lonDeg: 114.1694 },
    nominatim: { name: 'Victoria Harbour, Hong Kong, China', what: 'boundary=protected_area', latDeg: 22.3235534, lonDeg: 114.1145688, distanceM: 6562 },
    photon: { name: 'Victoria Harbour, Hong Kong, China', what: 'natural=strait', latDeg: 22.2903682, lonDeg: 114.1798246, distanceM: 1124 },
    osm: { name: '維多利亞港 Victoria Harbour', what: 'park/conservation (area centroid)', latDeg: 22.2870446, lonDeg: 114.1636833, distanceM: 919 },
    looked: 'On the Tsim Sha Tsui waterfront at the tip of Kowloon: the harbour in front, Central and the Peak across it.',
    verdict: 'viewpoint',
    note: 'A harbour has no single point. Nominatim/Photon\'s strait point is 1.1 km east in the water, the OSM conservation area centroid 919 m south-west; the waterfront point is where the view is.',
  },
  'mount-fuji': {
    given: { latDeg: 35.3606, lonDeg: 138.7274 },
    nominatim: { name: 'Mount Fuji, Oyama, Sunto County, Shizuoka Prefecture, Japan', what: 'natural=volcano', latDeg: 35.3628384, lonDeg: 138.7307677, distanceM: 394 },
    photon: { name: 'Mount Fuji, Oyama, Japan', what: 'natural=volcano', latDeg: 35.3628384, lonDeg: 138.7307677, distanceM: 394 },
    osm: { name: '剣ヶ峰', what: 'mountain_peak/peak', latDeg: 35.3606799, lonDeg: 138.7273532, distanceM: 10 },
    looked: 'Top: on the summit crater; oblique: the cone under the marker (hazy).',
    verdict: 'on-landmark',
    note: 'OSM 剣ヶ峰 (the highest point, on the crater rim) 10 m. Nominatim/Photon give the volcano\'s centre, 394 m north-east over the crater.',
  },
  'tokyo-tower': {
    given: { latDeg: 35.6586, lonDeg: 139.7454 },
    nominatim: { name: 'Tokyo Tower, タクシー乗り場, Shibakōen 4, Parc de Shiba, Minato, Tokyo, 105-0011, Japan', what: 'man_made=tower', latDeg: 35.6584491, lonDeg: 139.745536, distanceM: 21 },
    photon: { name: 'Tokyo Tower, Tokyo, Japan', what: 'man_made=tower', latDeg: 35.6584491, lonDeg: 139.745536, distanceM: 21 },
    osm: { name: '東京タワー', what: 'poi/attraction/attraction', latDeg: 35.6584513, lonDeg: 139.7455359, distanceM: 21 },
    looked: 'On the tower\'s footprint (OSM, the reddish square) in Shiba Park.',
    verdict: 'on-landmark',
    note: 'All lookups 21 m; inside the OSM footprint (render height 251 m).',
  },
  'angkor-wat': {
    given: { latDeg: 13.4125, lonDeg: 103.867 },
    nominatim: { name: 'Angkor Wat, West Entrance Causeway;Wat Spean Harl   (Ancient Bridge), Siem Reap', what: 'historic=ruins', latDeg: 13.412521, lonDeg: 103.8665921, distanceM: 44 },
    photon: { name: 'Angkor Wat, Siem Reap, Cambodia', what: 'tourism=attraction', latDeg: 13.412521, lonDeg: 103.8665921, distanceM: 44 },
    osm: { name: 'អង្គរវត្ត', what: 'poi/castle/ruins', latDeg: 13.4125229, lonDeg: 103.8665915, distanceM: 44 },
    looked: 'On the central temple inside the moat rectangle.',
    verdict: 'on-landmark',
    note: 'All lookups 44 m.',
  },
  'marina-bay-sands': {
    given: { latDeg: 1.2834, lonDeg: 103.8607 },
    nominatim: { name: 'Marina Bay Sands, 10, Bayfront Avenue, Bayfront Subzone, Civic District, Downtow', what: 'tourism=hotel', latDeg: 1.2836965, lonDeg: 103.8607226, distanceM: 33 },
    photon: { name: 'Marina Bay Sands, Singapore, Singapore', what: 'tourism=hotel', latDeg: 1.2836965, lonDeg: 103.8607226, distanceM: 33 },
    osm: { name: 'Marina Bay Sands', what: 'poi/lodging/hotel', latDeg: 1.2836944, lonDeg: 103.8607228, distanceM: 33 },
    looked: 'On the hotel\'s towers (OSM extrusions) by the bay.',
    verdict: 'on-landmark',
    note: 'All lookups 33 m; inside the OSM footprint (render height 207 m).',
  },
  'petronas-towers': {
    given: { latDeg: 3.1579, lonDeg: 101.7116 },
    nominatim: { name: 'Petronas Towers, Persiaran Petronas, Kuala Lumpur City Centre (KLCC), Kampung Ce', what: 'building=office', latDeg: 3.1579679, lonDeg: 101.7112048, distanceM: 45 },
    photon: { name: 'Petronas Towers, Kuala Lumpur, Malaysia', what: 'tourism=attraction', latDeg: 3.1579679, lonDeg: 101.7112048, distanceM: 45 },
    osm: { name: 'Menara Berkembar Petronas', what: 'poi/attraction/attraction', latDeg: 3.157967, lonDeg: 101.7112058, distanceM: 44 },
    looked: 'Between the two towers (OSM extrusions), under the skybridge.',
    verdict: 'on-landmark',
    note: 'Nominatim/Photon and the OSM Menara Berkembar Petronas point 44-45 m; the point is on the podium between the towers.',
  },
  'sydney-opera-house': {
    given: { latDeg: -33.8568, lonDeg: 151.2153 },
    nominatim: { name: 'Sydney Opera House, 2, Macquarie Street, Quay Quarter, Sydney, New South Wales', what: 'amenity=arts_centre', latDeg: -33.857198, lonDeg: 151.2151234, distanceM: 47 },
    photon: { name: 'Sydney Opera House, Sydney, Australia', what: 'amenity=arts_centre', latDeg: -33.857198, lonDeg: 151.2151234, distanceM: 47 },
    osm: { name: 'Sydney Opera House', what: 'poi/art_gallery/arts_centre', latDeg: -33.8571993, lonDeg: 151.2151229, distanceM: 47 },
    looked: 'On the opera house (model) on Bennelong Point.',
    verdict: 'on-landmark',
    note: 'All lookups 47 m.',
  },
  uluru: {
    given: { latDeg: -25.3444, lonDeg: 131.0369 },
    nominatim: { name: 'Uluṟu, Uluru Road, Petermann, Northern Territory, 0872, Australia', what: 'natural=bare_rock', latDeg: -25.3455545, lonDeg: 131.0369615, distanceM: 129 },
    photon: { name: 'Uluru, Australia', what: 'natural=peak', latDeg: -25.344857, lonDeg: 131.0325171, distanceM: 443 },
    osm: { name: 'Uluru', what: 'mountain_peak/peak', latDeg: -25.3448551, lonDeg: 131.0325193, distanceM: 443 },
    looked: 'On the rock; oblique: the monolith rising from the plain.',
    verdict: 'on-landmark',
    note: 'Nominatim\'s bare-rock centroid 129 m; Photon/OSM give the peak point 443 m west. The point is on the rock.',
  },
};
