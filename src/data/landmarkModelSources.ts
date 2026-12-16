/**
 * Where each landmark model's dimensions, positions and orientation come from: a copy of the
 * `sources` of scripts/build-models/landmarks/models/<id>.ts for every model in the manifest
 * (src/data/landmarkModels.ts), for the About & credits screen. GENERATED with the manifest by
 * scripts/build-models/landmarks/index.ts: do not edit by hand.
 */

export interface LandmarkModelSource {
  label: string;
  url: string;
}

export const LANDMARK_MODEL_SOURCES: Readonly<Record<string, readonly LandmarkModelSource[]>> = {
  "acropolis": [
    { label: "Parthenon (Wikipedia): 69.5 x 30.9 m, 73 x 34 m at the foot, the order 13.72 m, octastyle, 17 columns a side, the 1687 explosion (six columns of the south side fell), the east end altered by the Christian apse", url: "https://en.wikipedia.org/wiki/Parthenon" },
    { label: "Acropolis of Athens (Wikipedia): the flat-topped rock 150 m above the sea, its walls", url: "https://en.wikipedia.org/wiki/Acropolis_of_Athens" },
    { label: "Erechtheion (Wikipedia): the Ionic east porch of six columns, the north porch, the Porch of the Maidens, the west part 3 m lower", url: "https://en.wikipedia.org/wiki/Erechtheion" },
    { label: "Propylaea (Wikipedia): the hexastyle Doric porticoes, the wider middle span, the inner Ionic colonnade, the wings", url: "https://en.wikipedia.org/wiki/Propylaea_(Acropolis_of_Athens)" },
    { label: "Temple of Athena Nike (Wikipedia): tetrastyle Ionic front and back, about 8 x 5.5 m, on the bastion", url: "https://en.wikipedia.org/wiki/Temple_of_Athena_Nike" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): the Parthenon by parts (the krepis, the cella walls, the missing south entablature, the pediments), the outlines of the Erechtheion, the Old Temple, the Propylaea and the Nike temple, the cliff and wall line round the plateau", url: "https://www.openstreetmap.org/#map=18/37.9715/23.7262" },
  ],
  "angkor-wat": [
    { label: "Angkor Wat (Wikipedia): moat 190 m wide, 1.5 x 1.3 km; enclosure wall 1,024 x 802 m, 4.5 m; 350 m causeway; galleries 187 x 215 m, 100 x 115 m, Bakan 60 m square; central tower 65 m above the ground, faces west", url: "https://en.wikipedia.org/wiki/Angkor_Wat" },
    { label: "OpenStreetMap (API map data): moat, enclosure wall, gopuras, causeways, galleries, towers and their heights", url: "https://www.openstreetmap.org/way/1092292990" },
  ],
  "big-ben-westminster": [
    { label: "Big Ben / Elizabeth Tower (Wikipedia): 96 m (316 ft), 12 m square, dials 6.9 m at 54.9 m", url: "https://en.wikipedia.org/wiki/Big_Ben" },
    { label: "UK Parliament: Big Ben and the Elizabeth Tower", url: "https://www.parliament.uk/about/living-heritage/building/palace/big-ben/" },
    { label: "Palace of Westminster (Wikipedia): Victoria Tower 98.5 m and 22 m flagstaff, Central Tower 91 m, plan", url: "https://en.wikipedia.org/wiki/Palace_of_Westminster" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): outline, courtyards, tower and hall footprints, orientation", url: "https://www.openstreetmap.org/#map=18/51.4995/-0.1248" },
  ],
  "brandenburg-gate": [
    { label: "Brandenburger Tor (Wikipedia, de): 26 m with the Quadriga, 20.3 m, 62.5 x 11 m, columns 13.5 m x 1.73 m, passages 5.65 / 3.80 m", url: "https://de.wikipedia.org/wiki/Brandenburger_Tor" },
    { label: "Brandenburg Gate (Wikipedia, en): the Quadriga, history", url: "https://en.wikipedia.org/wiki/Brandenburg_Gate" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): piers, columns, entablature, attic, wings", url: "https://www.openstreetmap.org/#map=19/52.51627/13.37770" },
  ],
  "burj-khalifa": [
    { label: "Burj Khalifa (Wikipedia): 828 m architectural, roof 739.4 m, top floor 585.4 m, spire 242.6 m, 27 setbacks, Y plan", url: "https://en.wikipedia.org/wiki/Burj_Khalifa" },
    { label: "CTBUH Skyscraper Center: Burj Khalifa (height to architectural top 828 m)", url: "https://www.skyscrapercenter.com/building/burj-khalifa/3" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): building parts (setback heights, wing tips), position, orientation", url: "https://www.openstreetmap.org/#map=18/25.19722/55.27416" },
  ],
  "chichen-itza": [
    { label: "El Castillo (Wikipedia): 55.3 m base, 24 m + 6 m temple = 30 m, four stairs of 91 steps, nine terraces", url: "https://en.wikipedia.org/wiki/El_Castillo,_Chichen_Itza" },
    { label: "Chichen Itza (Wikipedia): Great Ball Court platforms 95 m long and 8 m high with rings; the plaza platforms", url: "https://en.wikipedia.org/wiki/Chichen_Itza" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): outlines and positions of the plaza buildings; El Castillo terrace parts", url: "https://www.openstreetmap.org/#map=18/20.6835/-88.5690" },
  ],
  "christ-the-redeemer": [
    { label: "Christ the Redeemer (Wikipedia): 30 m statue, 8 m pedestal, 28 m arm span, faces east, chapel", url: "https://en.wikipedia.org/wiki/Christ_the_Redeemer_(statue)" },
    { label: "Cristo Redentor (pt.wikipedia): 709 m above sea level, front toward Guanabara Bay, soapstone", url: "https://pt.wikipedia.org/wiki/Cristo_Redentor" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): pedestal outline, statue and chapel nodes, summit terrace", url: "https://www.openstreetmap.org/#map=19/-22.95192/-43.21046" },
  ],
  "cn-tower": [
    { label: "CN Tower (Wikipedia): 553.3 m, roof 457.2 m, SkyPod 446.5 m, main pod levels 338-356 m, antenna 96.1 m", url: "https://en.wikipedia.org/wiki/CN_Tower" },
    { label: "CN Tower: facts and figures (EdgeWalk at 356 m, LookOut 346 m, glass floor 342 m)", url: "https://www.cntower.ca/about-us/facts-and-figures" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): legs, core, pods and antenna parts with heights", url: "https://www.openstreetmap.org/#map=18/43.64259/-79.38709" },
  ],
  "colosseum": [
    { label: "Colosseum (Wikipedia): 189 x 156 m, 48 m high, arena 87 x 55 m, 80 arches, four storeys, the buttresses", url: "https://en.wikipedia.org/wiki/Colosseum" },
    { label: "Parco archeologico del Colosseo: the monument", url: "https://colosseo.it/en/area/the-colosseum/" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): outline of the surviving outer wall and the inner ring", url: "https://www.openstreetmap.org/#map=18/41.8902/12.4923" },
  ],
  "eiffel-tower": [
    { label: "Societe d'Exploitation de la Tour Eiffel: key figures (heights, platforms, base)", url: "https://www.toureiffel.paris/en/the-monument/key-figures" },
    { label: "Eiffel Tower (Wikipedia): base 125 m square, 330 m since 2022", url: "https://en.wikipedia.org/wiki/Eiffel_Tower" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): building parts, position and orientation", url: "https://www.openstreetmap.org/#map=18/48.8583/2.2945" },
  ],
  "empire-state-building": [
    { label: "Empire State Building (Wikipedia): roof 381 m, tip 443.2 m, top floor 373.1 m, footprint 424 x 187 ft, setbacks", url: "https://en.wikipedia.org/wiki/Empire_State_Building" },
    { label: "Empire State Building: facts and figures (86th-floor observatory at 1,050 ft)", url: "https://www.esbnyc.com/about/facts-figures" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): lot and the setback blocks with their heights", url: "https://www.openstreetmap.org/way/346338542" },
  ],
  "forbidden-city": [
    { label: "Forbidden City (Wikipedia): 961 x 753 m, 7.9 m wall 8.62 m thick at the base and 6.66 m at the top, 52 m moat, yellow roofs", url: "https://en.wikipedia.org/wiki/Forbidden_City" },
    { label: "北京故宫 (Chinese Wikipedia): wall 9.9 m high", url: "https://zh.wikipedia.org/wiki/北京故宫" },
    { label: "太和殿 (Chinese Wikipedia): 63.96 x 37 m, 26.92 m high, 35.05 m with the 8.13 m terrace, double-eaved hip roof", url: "https://zh.wikipedia.org/wiki/太和殿" },
    { label: "中和殿 (Chinese Wikipedia): 29 m, single-eaved pyramidal roof", url: "https://zh.wikipedia.org/wiki/中和殿" },
    { label: "保和殿 (Chinese Wikipedia): 29.5 m, double-eaved hip-and-gable roof", url: "https://zh.wikipedia.org/wiki/保和殿" },
    { label: "太和门 (Chinese Wikipedia): 23.8 m, double-eaved hip-and-gable roof", url: "https://zh.wikipedia.org/wiki/太和门" },
    { label: "神武门 (Chinese Wikipedia): 31 m, double-eaved hip roof", url: "https://zh.wikipedia.org/wiki/神武门" },
    { label: "Meridian Gate (Travel China Guide): 37.95 m on a 12 m platform; 午门 (Chinese Wikipedia): hall 60.05 x 25 m, wings of 13 bays", url: "https://www.travelchinaguide.com/attraction/beijing/forbidden/meridan_gate.htm" },
    { label: "Corner towers (Visit Beijing): 27.5 m, three tiers of eaves, 72 ridges", url: "https://www.visitbeijing.com.cn/article/47QkJJZ4Zls" },
    { label: "OpenStreetMap (API map data): wall, moat, gates, terrace tiers and halls, outlines and positions", url: "https://www.openstreetmap.org/relation/9511883" },
  ],
  "gateway-of-india": [
    { label: "Gateway of India (Wikipedia): 26 m high, central dome 15 m in diameter, yellow basalt, four turrets, jali screens, steps to the sea", url: "https://en.wikipedia.org/wiki/Gateway_of_India" },
    { label: "OpenStreetMap: the monument's outline and 3D parts (central block, side halls, turrets, dome) and the coastline of Apollo Bunder", url: "https://www.openstreetmap.org/way/28845634" },
    { label: "OpenStreetMap: the Apollo Bandar pedestrian area, the outline of the plaza held at 4.5 m", url: "https://www.openstreetmap.org/relation/6356858" },
  ],
  "golden-gate-bridge": [
    { label: "Golden Gate Bridge (Wikipedia): tower height, spans, clearance", url: "https://en.wikipedia.org/wiki/Golden_Gate_Bridge" },
    { label: "Golden Gate Bridge Highway & Transportation District: design and construction statistics", url: "https://www.goldengate.org/bridge/history-research/statistics-data/design-construction-stats/" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): tower parts, road centre lines, bridge ends", url: "https://www.openstreetmap.org/#map=16/37.8199/-122.4783" },
  ],
  "great-wall-mutianyu": [
    { label: "Mutianyu (Wikipedia): 7 to 8.5 m high, 4 to 5 m wide on top, granite, crenellated on both sides, the three-tower pass, 22 watchtowers on 2,250 m", url: "https://en.wikipedia.org/wiki/Mutianyu" },
    { label: "OpenStreetMap: the line of the wall (ways 85322148, 85322145, 80502613) and the outlines of Towers 1-23", url: "https://www.openstreetmap.org/way/85322148" },
  ],
  "hagia-sophia": [
    { label: "Hagia Sophia (Wikipedia): 82 x 73 m, height 55 m, interior height 55.6 m, pendentive diameter 32.7-33.5 m", url: "https://en.wikipedia.org/wiki/Hagia_Sophia" },
    { label: "Live Science: the four minarets, more than 200 feet (60 m) tall (Kleiner)", url: "https://www.livescience.com/27574-hagia-sophia.html" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): building parts of the dome, semi-domes, buttresses, narthex, minarets", url: "https://www.openstreetmap.org/#map=19/41.00853/28.98005" },
  ],
  "hollywood-sign": [
    { label: "Hollywood Sign (Wikipedia): letters 45 ft (13.7 m) tall, 31-39 ft wide, 450 ft long, 1,578 ft elevation, steel on concrete footings", url: "https://en.wikipedia.org/wiki/Hollywood_Sign" },
    { label: "OpenStreetMap: the sign node (position)", url: "https://www.openstreetmap.org/node/3204926589" },
  ],
  "iguazu-falls": [
    { label: "Iguazu Falls (Wikipedia): 2.7 km of falls, 60-82 m high; the Devil's Throat, U-shaped, 82 m high, 150 m wide and 700 m long", url: "https://en.wikipedia.org/wiki/Iguazu_Falls" },
    { label: "OpenStreetMap: the Devil's Throat brink (cliff line)", url: "https://www.openstreetmap.org/way/27995445" },
    { label: "OpenStreetMap: the cliff around the throat", url: "https://www.openstreetmap.org/way/551980154" },
    { label: "OpenStreetMap: the river above the falls (water area)", url: "https://www.openstreetmap.org/relation/3461132" },
    { label: "OpenStreetMap: the arm of the river above the Argentine falls (water area)", url: "https://www.openstreetmap.org/relation/7937989" },
    { label: "OpenStreetMap: the river below the falls and the San Martin basin (water area); its edge with the areas above is the line of falls", url: "https://www.openstreetmap.org/relation/94184" },
  ],
  "jerusalem-old-city": [
    { label: "Dome of the Rock (Encyclopaedia Britannica): octagon, outer walls about 11 m high", url: "https://www.britannica.com/topic/Dome-of-the-Rock" },
    { label: "Dome of the Rock (Wikipedia): dome about 20 m in diameter on a drum with 16 supports, gilded plates, blue Ottoman tiles", url: "https://en.wikipedia.org/wiki/Dome_of_the_Rock" },
    { label: "Walls of Jerusalem (Wikipedia): 4 018 m long, 12 m high on average, 2.5 m thick, 34 towers, the gates", url: "https://en.wikipedia.org/wiki/Walls_of_Jerusalem" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): Dome of the Rock octagon (17 m) and dome (34 m), the Old City boundary along the walls, gate positions", url: "https://www.openstreetmap.org/#map=16/31.7775/35.2318" },
  ],
  "las-vegas-strip": [
    { label: "Paris Las Vegas (Wikipedia): Eiffel Tower replica, half scale, 540 ft (164.6 m), deck at 460 ft", url: "https://en.wikipedia.org/wiki/Paris_Las_Vegas" },
    { label: "The Strat (Wikipedia): 1,149 ft (350.2 m), three legs to 264 ft, 12-storey pod from about 775 ft, 149 ft needle", url: "https://en.wikipedia.org/wiki/The_Strat" },
    { label: "Luxor Las Vegas (Wikipedia): 30-storey pyramid 357 ft (109 m), black glass; Sphinx 106 x 80 x 262 ft", url: "https://en.wikipedia.org/wiki/Luxor_Las_Vegas" },
    { label: "High Roller (Wikipedia): 550 ft (167.6 m) tall, 520 ft (158.5 m) diameter, 28 cabins of 22 ft (6.7 m)", url: "https://en.wikipedia.org/wiki/High_Roller_(Ferris_wheel)" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): positions and outlines (tower, pyramid, Sphinx, legs)", url: "https://www.openstreetmap.org/#map=14/36.1215/-115.1660" },
  ],
  "leaning-tower-of-pisa": [
    { label: "Leaning Tower of Pisa (Wikipedia): 55.86 m low side, 56.67 m high side, base 15.484 m, tilt 3.97 degrees (3.9 m), leaning south", url: "https://en.wikipedia.org/wiki/Leaning_Tower_of_Pisa" },
    { label: "Pisa Baptistery (Wikipedia): 54.86 m high, 34.13 m across, the dome lead on the south-east and red tiles on the north-west", url: "https://en.wikipedia.org/wiki/Pisa_Baptistery" },
    { label: "Pisa Cathedral (Wikipedia): Latin cross, double aisles, apses, elliptical dome, four tiers of facade loggias", url: "https://en.wikipedia.org/wiki/Pisa_Cathedral" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): outlines and heights of the tower, cathedral, dome and baptistery", url: "https://www.openstreetmap.org/#map=18/43.7231/10.3955" },
  ],
  "machu-picchu": [
    { label: "Machu Picchu (Wikipedia): citadel at about 2,430 m on the ridge above the Urubamba; dry-stone granite walls, terraces", url: "https://en.wikipedia.org/wiki/Machu_Picchu" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): 102 building outlines and 33 terrace strips; temple names (POIs)", url: "https://www.openstreetmap.org/#map=18/-13.1635/-72.5450" },
  ],
  "marina-bay-sands": [
    { label: "Marina Bay Sands (Wikipedia): three 55-storey towers, SkyPark 340 m, cantilever 66.5 m, 146 m infinity pool, curved east legs", url: "https://en.wikipedia.org/wiki/Marina_Bay_Sands" },
    { label: "CTBUH Skyscraper Center: Marina Bay Sands Hotel Tower 1, 206.9 m", url: "https://www.skyscrapercenter.com/building/marina-bay-sands-hotel-tower-1/2730" },
    { label: "Arup: the SkyPark sits 200 m high straddling the three towers", url: "https://www.arup.com/projects/marina-bay-sands-integrated-resort/" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): tower footprints and orientations, SkyPark outline", url: "https://www.openstreetmap.org/#map=18/1.2836/103.8607" },
  ],
  "mont-saint-michel": [
    { label: "Abbaye du Mont-Saint-Michel (Wikipedia, fr): the floor of the church, cloister and refectory 78.60 m above the sea, the entrance 50.30 m, floor to sword 78.50 m, the spire 40 m, the statue 3.5 m, the nave walls 17 m, the choir vault 25 m, La Merveille three storeys 40 m high, the west bays demolished", url: "https://fr.wikipedia.org/wiki/Abbaye_du_Mont-Saint-Michel" },
    { label: "Mont-Saint-Michel (Wikipedia): the tidal island, the village and its walls, the abbey on the summit", url: "https://en.wikipedia.org/wiki/Mont-Saint-Michel" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): the shore of the island, the church by parts (nave, aisles, transept, tower, spire, choir, chevet, flying buttresses), the outlines of the abbey buildings, La Merveille and the cloister, the houses of the village, the towers and the Tour Boucle", url: "https://www.openstreetmap.org/#map=18/48.6359/-1.5113" },
  ],
  "neuschwanstein-castle": [
    { label: "Neuschwanstein Castle (Wikipedia): northern stair tower 65 m, Rectangular Tower 45 m, Hall of the Singers 27 x 10 m, 150 m long", url: "https://en.wikipedia.org/wiki/Neuschwanstein_Castle" },
    { label: "Schloss Neuschwanstein (Wikipedia, de): Anlage rund 150 m lang, fünfgeschossiger Palas", url: "https://de.wikipedia.org/wiki/Schloss_Neuschwanstein" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): plan and heights of the gatehouse, towers, Knights House, Bower and Palas", url: "https://www.openstreetmap.org/#map=18/47.55760/10.74980" },
  ],
  "niagara-falls": [
    { label: "Niagara Falls (Wikipedia): Horseshoe Falls 57 m high; American Falls 21-30 m to the boulders at its base", url: "https://en.wikipedia.org/wiki/Niagara_Falls" },
    { label: "OpenStreetMap: Horseshoe Falls waterfall area (brink, base)", url: "https://www.openstreetmap.org/way/56539663" },
    { label: "OpenStreetMap: American Falls and Bridal Veil Falls waterfall areas", url: "https://www.openstreetmap.org/way/217355188" },
  ],
  "palm-jumeirah": [
    { label: "Atlantis The Palm (Wikipedia): 93.0 m, East and West wings, 1 544 rooms, opened 2008", url: "https://en.wikipedia.org/wiki/Atlantis_The_Palm" },
    { label: "Palm Jumeirah (Wikipedia): trunk, sixteen fronds, crescent, reclaimed 2001-2006", url: "https://en.wikipedia.org/wiki/Palm_Jumeirah" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): Atlantis outline (slab 171 x 27 m, Y ends, 265 m over all)", url: "https://www.openstreetmap.org/#map=17/25.1304/55.1171" },
  ],
  "petra": [
    { label: "Al-Khazneh (Wikipedia): 25.3 m wide, 39.1 m high; hexastyle portico, tholos and urn", url: "https://en.wikipedia.org/wiki/Al-Khazneh" },
    { label: "Ad Deir (Wikipedia): facade 47 m high and 48 m wide, the 8 m door, Doric frieze with roundels, corner towers", url: "https://en.wikipedia.org/wiki/Ad_Deir" },
    { label: "Petra (Wikipedia): the Siq, the Outer Siq, the city", url: "https://en.wikipedia.org/wiki/Petra" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): Treasury outline, the As-Siq track and Outer Siq, cliff edges (bare rock)", url: "https://www.openstreetmap.org/#map=19/30.32208/35.45152" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): Monastery outline and forecourt", url: "https://www.openstreetmap.org/#map=19/30.33821/35.43098" },
  ],
  "petronas-towers": [
    { label: "Petronas Towers (Wikipedia): 451.9 m, spire 46.4 m, top floor 375 m, skybridge on levels 41-42 at 170 m, 58.4 m long, arch legs 51 m from level 29", url: "https://en.wikipedia.org/wiki/Petronas_Towers" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): tower, annex and skybridge parts with heights, positions and orientation", url: "https://www.openstreetmap.org/#map=18/3.1579/101.7117" },
  ],
  "pyramids-of-giza": [
    { label: "Great Pyramid of Giza (Wikipedia): base 230.33 m, height 138.5 m today, 146.6 m originally", url: "https://en.wikipedia.org/wiki/Great_Pyramid_of_Giza" },
    { label: "Pyramid of Khafre (Wikipedia): base 215.25 m, height 136.4 m today, 143.5 m originally", url: "https://en.wikipedia.org/wiki/Pyramid_of_Khafre" },
    { label: "Pyramid of Menkaure (Wikipedia): base 102.2 x 104.6 m, height 61 m today, 65.5 m originally", url: "https://en.wikipedia.org/wiki/Pyramid_of_Menkaure" },
    { label: "Great Sphinx of Giza (Wikipedia): 73 m long, 19 m wide, 20 m high", url: "https://en.wikipedia.org/wiki/Great_Sphinx_of_Giza" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): footprints, positions, queens' pyramid heights", url: "https://www.openstreetmap.org/#map=16/29.9767/31.1326" },
  ],
  "sagrada-familia": [
    { label: "Sagrada Família (Wikipedia): Tower of Jesus Christ 172.5 m (20 February 2026), 90 x 60 m, nave 45 m wide, vaults 45/30/60/75 m, Glory facade incomplete", url: "https://en.wikipedia.org/wiki/Sagrada_Fam%C3%ADlia" },
    { label: "Basílica de la Sagrada Família, visitor booklet (2026): Mary 138 m with its star, Evangelists 135 m, apostles 98.5-120 m", url: "https://sagradafamilia.org/documents/20142/1693659/SF_Booklet_10_20260227_digital_AF.pdf/b2061581-3ab8-b179-44b6-7825004f4162" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): positions and heights of the towers, the outline of the church and sacristies", url: "https://www.openstreetmap.org/#map=18/41.4036/2.1744" },
  ],
  "santorini-oia": [
    { label: "Oia (Wikipedia): the village on the caldera rim, its whitewashed houses, churches and windmills", url: "https://en.wikipedia.org/wiki/Oia,_Greece" },
    { label: "Santorini (Wikipedia): the caldera", url: "https://en.wikipedia.org/wiki/Santorini" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): buildings of Oia, places of worship (Panagia Platsani, Agios Nikolaos, Agia Paraskevi and chapels), the windmills", url: "https://www.openstreetmap.org/#map=17/36.4618/25.3753" },
  ],
  "shanghai-bund": [
    { label: "Oriental Pearl Tower (Wikipedia): 468 m, top floor 351 m, 137 m antenna, three spheres on three pillars", url: "https://en.wikipedia.org/wiki/Oriental_Pearl_Tower" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): the tower's parts (spheres, columns, legs, antenna) and the heights of the Pudong towers", url: "https://www.openstreetmap.org/#map=18/31.2419/121.4953" },
  ],
  "st-basils-red-square": [
    { label: "Saint Basil's Cathedral (Wikipedia): height 47.5 m, nine churches on one base, bell tower, galleries", url: "https://en.wikipedia.org/wiki/Saint_Basil%27s_Cathedral" },
    { label: "Spasskaya Tower (Wikipedia): 71 m with the star, clock dials 6.12 m", url: "https://en.wikipedia.org/wiki/Spasskaya_Tower" },
    { label: "Kremlin towers (Wikipedia): heights of the Nikolskaya, Senate, Nabatnaya, Konstantino-Eleninskaya and Beklemishevskaya towers", url: "https://en.wikipedia.org/wiki/Kremlin_towers" },
    { label: "Moscow Kremlin Wall (Wikipedia): 5-19 m high, 3.5-6.5 m thick, swallowtail merlons 2-2.5 m", url: "https://en.wikipedia.org/wiki/Moscow_Kremlin_Wall" },
    { label: "Lenin's Mausoleum (Wikipedia): stepped red granite and labradorite tomb, 12 m high", url: "https://en.wikipedia.org/wiki/Lenin%27s_Mausoleum" },
    { label: "Lobnoye Mesto (Wikipedia): round stone platform on Red Square", url: "https://en.wikipedia.org/wiki/Lobnoye_Mesto" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): cathedral parts and outline, wall and tower parts, positions", url: "https://www.openstreetmap.org/#map=17/55.75250/37.62000" },
  ],
  "st-peters-basilica": [
    { label: "St. Peter's Basilica (Wikipedia): facade 114.69 x 45.55 m, 136.57 m from the floor to the cross, length 220 m, sixteen pairs of drum columns", url: "https://en.wikipedia.org/wiki/St._Peter%27s_Basilica" },
    { label: "Vatican: Dome and lantern (external diameter 58.90 m, ball 2.50 m, cross 3.33 m)", url: "https://www.vatican.va/content/vatican/en/ra/cupolone-lanterna.html" },
    { label: "Vatican: Colonnade and statues of the saints (284 columns in four rows, 13 m, 16.77 m deep, 140 statues of 3.10 m)", url: "https://www.vatican.va/content/vatican/en/ra/colonnato-statue-santi.html" },
    { label: "St. Peter's Square (Wikipedia): the oval, the obelisk (25.5 m shaft, 41 m with the cross), the fountains", url: "https://en.wikipedia.org/wiki/St._Peter%27s_Square" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): outlines of the basilica, dome, minor domes, facade columns, corridors and colonnade", url: "https://www.openstreetmap.org/#map=18/41.9022/12.4555" },
  ],
  "statue-of-liberty": [
    { label: "National Park Service: Statue of Liberty statistics (heights, arm, head, tablet, waist)", url: "https://www.nps.gov/stli/learn/historyculture/statue-statistics.htm" },
    { label: "Statue of Liberty (Wikipedia): pedestal 27.13 m, 62 ft square at the base and 39.4 ft at the top", url: "https://en.wikipedia.org/wiki/Statue_of_Liberty" },
    { label: "National Park Service: Fort Wood, the eleven-pointed star fort under the statue", url: "https://www.nps.gov/places/000/fort-wood.htm" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): pedestal, terraces and the star fort footprint", url: "https://www.openstreetmap.org/#map=18/40.68925/-74.04453" },
  ],
  "stonehenge": [
    { label: "Stonehenge (Wikipedia): the sarsen circle 30 m across, uprights 4.11 x 2.13 x 1.06 m, lintels 3.2 x 1 x 0.8 m with their tops at 4.9 m, the horseshoe of five trilithons 13.7 m across, the Great Trilithon (one upright, 6.7 m above the ground), the bluestones, the Slaughter Stone (4.9 m, fallen), the falls and re-erections of 1797, 1900, 1958 and 1963", url: "https://en.wikipedia.org/wiki/Stonehenge" },
    { label: "Heel Stone (Wikipedia): 4.7 m high to its tapered top, 2.4 m thick, leaning 27 degrees toward the circle, 77.4 m from the centre", url: "https://en.wikipedia.org/wiki/Heel_Stone" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): the henge outline (centre) and the Avenue (direction of the axis)", url: "https://www.openstreetmap.org/#map=19/51.17883/-1.82618" },
  ],
  "sydney-opera-house": [
    { label: "Sydney Opera House (Wikipedia): highest shell 67 m above sea level, 1.8 ha, shells from one sphere", url: "https://en.wikipedia.org/wiki/Sydney_Opera_House" },
    { label: "Structurae: Sydney Opera House, 183 m long and 120 m wide", url: "https://structurae.net/en/structures/sydney-opera-house" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): building outline, hall and theatre positions", url: "https://www.openstreetmap.org/way/95968723" },
  ],
  "taj-mahal": [
    { label: "Taj Mahal (Wikipedia): plinth 95.5 m square and 6 m high, 73 m to the finial, dome, drum and finial", url: "https://en.wikipedia.org/wiki/Taj_Mahal" },
    { label: "Origins and architecture of the Taj Mahal (Wikipedia), dimensional table after Koch and Barraud: terrace 300 x 111.89 m, charbagh 296.31 m, mausoleum 56.9 m, minarets 43.02 m, mosque 56.6 x 23.38 m, Great Gate 41.2 x 34 x 23.07 m", url: "https://en.wikipedia.org/wiki/Origins_and_architecture_of_the_Taj_Mahal" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): mausoleum parts, minarets, garden beds, tanks", url: "https://www.openstreetmap.org/#map=18/27.1750/78.0421" },
  ],
  "tokyo-tower": [
    { label: "Tokyo Tower (Wikipedia): 332.9 m, 90 m antenna, two-storey Main Deck at 150 m, Top Deck at 249.6 m, international orange and white", url: "https://en.wikipedia.org/wiki/Tokyo_Tower" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): tower parts and widths by height, leg footings, FootTown outline, orientation", url: "https://www.openstreetmap.org/#map=18/35.6586/139.7454" },
  ],
  "tower-bridge": [
    { label: "Tower Bridge (Wikipedia): 65 m towers, 61 m span, 82 m side spans, 290 m length, walkways 44 m, clearance 29 ft, widths", url: "https://en.wikipedia.org/wiki/Tower_Bridge" },
    { label: "Tower Bridge (official site): history and engineering", url: "https://www.towerbridge.org.uk/discover/history" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): towers, piers, walkways, abutments, orientation", url: "https://www.openstreetmap.org/#map=18/51.5055/-0.0754" },
  ],
  "venice-st-marks": [
    { label: "St Mark's Campanile (Wikipedia): 98.6 m, the brick shaft 12 m square and 50 m tall, the belfry, the attic with the lion and Justice, the pyramid, the archangel Gabriel, the Loggetta", url: "https://en.wikipedia.org/wiki/St_Mark%27s_Campanile" },
    { label: "St Mark's Basilica (Wikipedia): 76.5 x 62.6 m, the five domes (the outer domes 43 m high), the west front and the four horses on the terrace", url: "https://en.wikipedia.org/wiki/St_Mark%27s_Basilica" },
    { label: "Doge's Palace (Wikipedia): the Gothic fronts on the Piazzetta and the Molo (arcade, loggia, pink upper wall, crenellations)", url: "https://en.wikipedia.org/wiki/Doge%27s_Palace" },
    { label: "Columns of San Marco and San Todaro (Wikipedia): the two granite columns with the lion and St Theodore", url: "https://en.wikipedia.org/wiki/Columns_of_San_Marco_and_San_Todaro" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): outlines of the Campanile, the basilica and its domes, the palace wings, the positions of the columns", url: "https://www.openstreetmap.org/#map=18/45.4340/12.3393" },
  ],
  "victoria-falls": [
    { label: "Victoria Falls (Wikipedia): 1,708 m wide, 108 m high, the First Gorge chasm", url: "https://en.wikipedia.org/wiki/Victoria_Falls" },
    { label: "OpenStreetMap: the Zambezi line along the chasm floor and the rain-forest viewpoints 1-15 on its south rim", url: "https://www.openstreetmap.org/#map=16/-17.9250/25.8540" },
  ],
  "victoria-harbour": [
    { label: "Bank of China Tower (Wikipedia): roof 315 m, masts to 367.4 m, 72 floors, four corner columns and triangular frameworks", url: "https://en.wikipedia.org/wiki/Bank_of_China_Tower_(Hong_Kong)" },
    { label: "Pei Cobb Freed & Partners: a 52-meter cube divided into four triangular shafts that end quadrant by quadrant", url: "https://pcfarchitects.com/projects/bank-of-china-tower/" },
    { label: "Two International Finance Centre (Wikipedia): 412 m, roof 407 m, top floor 387.6 m, 88 floors", url: "https://en.wikipedia.org/wiki/Two_International_Finance_Centre" },
    { label: "OpenStreetMap (via OpenFreeMap tiles): footprints of both towers, the Bank of China's four triangles and its two masts, the heights of the rest of the skyline", url: "https://www.openstreetmap.org/#map=17/22.2820/114.1600" },
  ],
};
