# Open Skies

Open Skies is a multiplayer flight simulator that runs in the browser. Pick a real aircraft, start
anywhere on Earth and fly over real terrain, satellite imagery, OpenStreetMap buildings and our own
3D models of 50 famous places, alone or in a room with up to 15 friends. It works on desktop
(keyboard, mouse, gamepad) and on phones and tablets (on-screen controls).

- **Aircraft:** five civil types (Cessna 172S, Diamond DA62, Airbus A320neo, Boeing 787-9 and
  Airbus A350-900) and five fighter jets (F-16C Fighting Falcon, F/A-18E Super Hornet, F-35A
  Lightning II, Eurofighter Typhoon and Sukhoi Su-27). Their performance comes from published
  figures, which are unit-tested (see [Aircraft](#aircraft)). The flight model runs at a fixed
  120 Hz and covers lift, drag, thrust and weight, stall and recovery, the ISA atmosphere, flaps,
  gear, spoilers, wheel brakes, and ground handling; for the jets also supersonic aerodynamics,
  afterburning engines, fly-by-wire control laws with g and angle-of-attack limiters, speedbrakes
  and drag chutes. There are two handling modes: "Assisted" (the default) and "Realistic".
- **Views:** a cockpit for each type with working instruments, and an external chase camera you
  can orbit and zoom.
- **World:** a true-scale WGS84 globe (CesiumJS) built only from keyless open data. It has real
  sun position, a time-of-day slider, real local time, weather presets with cloud layers, wind
  that pushes the aircraft, and collision with terrain, buildings and landmarks. After a crash
  you are put back in the air at the same place.
- **Go anywhere:** search for a place, an address or coordinates. You can also open the
  Landmarks menu (50 places with thumbnails), the minimap and a full-screen world map.
- **Multiplayer:** no accounts, just a nickname. Rooms have a 6-character code and a share link,
  and public rooms can be browsed. Rooms include chat, "Fly to friend" and a host-only
  "Everyone go to…". Remote aircraft are interpolated and show name tags with distances.

## Aircraft

The figures each type is tested against are published ones. Every data file
(`src/sim/aircraft/data/<id>.ts`) lists its sources at the top and says, next to each number,
which source it comes from or that it is DERIVED or an ESTIMATE. The fighter tests name each
source's reliability: **A** a manufacturer, government or NASA document; **B** a reputable
secondary source (Flight International, Wikipedia citing a primary source, Aerospaceweb); **C** a
weak one (uncited, a forum, a simulator manual). In the aircraft picker, figures no source gives
read "not published" or carry "derived" / "estimate", and figures whose only source is C grade
carry "unverified". The type names only identify the aircraft; Open Skies is not affiliated with
any manufacturer (see [credits](#data-sources-licences-and-credits)).

**Civil types.** Cessna 172S Skyhawk SP, Diamond DA62, Airbus A320neo, Boeing 787-9 and Airbus
A350-900. Their stall and cruise speeds, climb rates and ceilings are tested against the
manufacturers' handbooks and airport-planning documents (`tests/unit/sim/`):
cruise within 5 %, climb within 15 %, ceilings within 10 %.

**Fighter jets.** F-16C, F/A-18E, F-35A, Typhoon and Su-27, flight only: no weapons, stores,
targeting or radar. Each has its type's fly-by-wire limits on g and angle of attack (the Su-27
its own limiting system), an afterburning engine (dry and wet thrust against Mach and altitude,
spool-up, afterburner light-off), drag that rises through Mach 1, a speedbrake and, on the Typhoon
and Su-27, a drag chute. The HUD adds Mach, g, angle of attack, MIL / AB, SPD BRK, CHUTE and
OVER G. The numbers below are what the model does on the current code, from
`tests/unit/sim/fighters/figures.test.ts` (tolerance 5 % for speeds, ceilings and approach
speeds, ±0.2 g and ±1° for the limiters, 15 % for climb, roll rate and take-off). *Fitted* means
the model was tuned to that figure, so its test only guards it. Air starts and teleports put a
jet at 350 kt calibrated (at most 80 % of its speed limit and Mach 0.85, and slower where it
could not hold that without afterburner); runway starts are on the ground with the parking brake
set.

| Type (variant) | Engines (dry / afterburner, each) | Published figures the model meets | Published figures it misses |
|---|---|---|---|
| F-16C Fighting Falcon (Block 50) | 1 × GE F110-GE-129, 76.3 / 131.2 kN | Mach 2.05 at 40,000 ft and 800 kt at sea level (fitted, B); zero-lift drag at Mach 0.86–2.0 within 2.9 % and drag due to lift within 3.2 % (B); +9 g and 25° AoA limits (A); roll rate 324°/s (A); approach at 13° AoA gives 155 kt at 12,000 kg (C); below Mach 1 at sea level without afterburner | Without afterburner it holds Mach 1.07 at 36,089 ft (1.04 at 20,000 ft, 1.08 at 30,000 ft); it is not on Wikipedia's list of supercruising aircraft (C), so the target is below Mach 1 (see Known limitations). Initial climb 65,600 ft/min at Mach 0.98 against 50,000 (+31 %; C, conditions not stated). Take-off roll 339 m against 533 m (C; the source is an F-16A with 4,000 lb of stores). Approach at 10,000 kg about 141 kt, under the 150–165 kt band |
| F/A-18E Super Hornet | 2 × GE F414-GE-400, 57.8 / 97.9 kN | Mach 1.8 at 40,000 ft and 700 kt at sea level (fitted, B); 7.5 g up to 19,140 kg falling to 5.5 g at maximum mass (B); 48° AoA (B); roll 225°/s (B); approach 121 kt with full flaps (fitted, B) and 132 kt with half flaps; initial climb +10 % (C); without afterburner below Mach 1 at every altitude from sea level to 50,000 ft, also at empty weight + 1 t (Mach 0.98 at 36,089 ft, at most 0.99 near 24,000 ft; fitted to that, because it is not on Wikipedia's list of supercruising aircraft, C) | Take-off roll 259 m / 8.5 s against 365 m / 13 s (−29 %; B, measured on an F model at 16 t with half flaps, an 8 kt headwind and rotation at 120 kt) |
| F-35A Lightning II | 1 × P&W F135-PW-100, 124.5 / 191.3 kN | Mach 1.6 (fitted, A); 700 kt at sea level: 683 kt (−2.4 %, fitted, B); Mach 1.2 without afterburner: 1.24 at 36,089 ft (fitted, B); 700 KCAS overspeed limit (B); +9 g (A); 50° AoA (B); below Mach 1 at sea level without afterburner | — (apart from the ceiling, below). No climb, roll-rate or take-off figure is published, so none is tested |
| Eurofighter Typhoon (single seat) | 2 × Eurojet EJ200, 60 / 90 kN | Mach 2.0 at 11,000 m (fitted, A) and 1,530 km/h at sea level (fitted, C); +9 / −3 g (A); 25° AoA (sources give 25–32°); roll over 200°/s (B); brakes off to lift-off in 8.0 s (published under 8 s, A); 200 kt to Mach 1 at low level in 25 s (under 30 s, A); brakes off to 35,000 ft and Mach 1.5 in 89 s (under 150 s, A); initial climb −4 % (C); reheat unstick −11 % and dry take-off +8 % (B); supercruise Mach 1.5: 1.52 at 36,089 ft, clean (fitted, B; published with air-to-air missiles); below Mach 1 at sea level without afterburner | — (apart from the ceiling, below) |
| Sukhoi Su-27 (Su-27S) | 2 × Saturn AL-31F, 75.2 / 122.6 kN | Mach 2.35 at 11,000 m and 1,400 km/h at sea level (fitted, B); 9 g (B); 26° AoA (C); landing speed 224–242 km/h (published 225–240, B); stall 195 km/h (published 200, fitted); climb −12 % (B); take-off run 396 m against 450 m (−12 %, B; another source gives 650–800 m); roll rate peaks between 550 and 850 km/h; without afterburner below Mach 1 at every altitude from sea level to 50,000 ft, also at empty weight + 1 t (Mach 0.98 at 36,089 ft, at most 0.99 near 24,000 ft; fitted to that, because it is not on Wikipedia's list of supercruising aircraft, C) | Practical ceiling, below |

"Without afterburner" means the throttle at the MIL detent, clean, accelerating level from Mach 0.8;
flown in the full model with an altitude hold, each jet settles within 0.003 of these trimmed
values (after 139 to 971 s).

Every jet climbs higher than its published ceiling: at full afterburner the model still climbs
100 ft/min at 59,800 ft (F-35A), 61,400 ft (F/A-18E), 71,100 ft (F-16C), 71,500 ft (Su-27; its best
climb there is at Mach 1.6, the end of the range searched, and with the range opened to Mach 2.2 it
reaches 74,800 ft at Mach 1.74) and 73,700 ft (Typhoon). The US and Eurofighter ceilings are
published as lower bounds ("above 50,000 ft", "over 55,000 ft"), which the model meets, but it is
outside 10 % of them (the Typhoon also above its 20,000 m maximum flight altitude); the Su-27's
18,500 m (60,700 ft, +18 %) is a measured value, and the model misses it. To meet them, the
afterburner thrust at those heights would have to be 19 % (F-35A), 30 % (F/A-18E), 32 % (Su-27),
34 % (Typhoon) and 50 % (F-16C) lower; no source gives an engine or drag effect of that size there,
and tuning to the ceilings would only fit the figures under test. The one published engine table
that reaches that high (NASA TP-1538, the F-16A's F100: from 40,000 to 50,000 ft its maximum thrust
falls 5–9 % faster than the air pressure) lowers them by only 2,200–3,700 ft when applied to all
five and carried on above 50,000 ft; it was tried and not adopted, because it closes at most a
third of any gap and its extension above 50,000 ft is not published.

## Controls

Every key can be rebound in Settings → Controls. The pause menu's *Controls help* lists the same
controls in the game.

### Keyboard

| Key | Action |
|---|---|
| W / S | Pitch: W pushes the nose down, S pulls it up (the "Invert pitch" setting swaps them) |
| A / D | Roll left / right |
| Q / E | Rudder left / right (also steers the nose wheel) |
| Shift / Ctrl | Throttle up / down (also PageUp / PageDown and = / -). Jets: a press stops at the MIL detent; let go and press again to go into the afterburner. Coming back from the afterburner, a press stops at MIL again |
| F / V | Flaps down / up one notch (jets: F-16C AUTO / ALT FLAPS, F/A-18E AUTO / HALF / FULL; the F-35A, Typhoon and Su-27 have automatic flaps only) |
| G | Landing gear |
| B | Wheel brakes while held; double tap sets the parking brake, a tap releases it. Typhoon and Su-27: pressing it on the runway between 30 kt and 190 kt (Typhoon) or 160 kt (Su-27) streams the drag chute (CHUTE on the HUD). The chute is let go below 30 kt, when the throttle goes past MIL or once airborne, and is back for the next flight |
| X | Spoilers (airliners) / speedbrake (jets) |
| [ / ] | Pitch trim nose down / up (Realistic handling; on the fly-by-wire jets it trims the commanded g) |
| C | Switch view (outside / cockpit) |
| M | World map |
| T | Teleport (search, landmarks, coordinates) |
| P | Pause |
| Esc | Pause menu (and closes dialogs) |
| R | Reset the flight (back in the air at the same place) |
| F3 or ` | Debug readout |

Mouse: drag on the 3D view to orbit the chase camera, or to look around in the cockpit. The wheel
zooms, and a double click recentres the view.

### On-screen controls (touch)

These controls appear on touch devices. You can also switch them on for desktop in Settings →
Controls ("On-screen flight controls: Always").

- **Stick (bottom right):** drag up to lower the nose, down to raise it, and sideways to roll. It
  springs back when you let go.
- **Throttle slider (bottom left):** slide it, or tap the track to jump the lever there. On a jet
  the track shows the MIL gate and the AB zone above it: a slide stops at MIL; lift your finger
  and slide again from MIL to go into the afterburner (and back down the same way). The handle
  reads like the HUD: percent of military power, MIL, or the afterburner percentage in the AB zone.
- **Buttons:** rudder left and right (hold), FLAPS up and down, GEAR, BRAKE (hold; on the Typhoon
  and Su-27 it also streams the drag chute on the runway), PARK, SPLR (airliners) or SPD BRK
  (jets), VIEW and MAP.
- **Toolbar (top):** view, map, teleport, time and weather, multiplayer ("Fly with friends"), chat
  in a room, settings, and the pause menu. On phones, the tools that do not fit go under "More".
- **Camera:** drag with one finger to orbit or look around, pinch to zoom, double tap to recentre.

### Gamepad

Any controller that reports the standard layout works (Xbox, PlayStation, Switch Pro and most
others). Settings → Controls → Gamepad shows live meters for the sticks and triggers.

| Control | Action |
|---|---|
| Left stick | Pitch and roll |
| Left / right trigger | Rudder left / right (analogue) |
| Right stick up / down | Throttle up / down. Jets: the lever stops at MIL; let the stick centre and push again for the afterburner |
| A (Cross) | Landing gear |
| B (Circle) | Wheel brakes (two quick presses set the parking brake; on the Typhoon and Su-27 also the drag chute) |
| X (Square) | Spoilers / speedbrake |
| Y (Triangle) | Switch view |
| D-pad down / up | Flaps down / up |
| LB / RB | Pitch trim (Realistic handling) |
| View / Back | Map |
| Menu / Start | Pause |

On a controller without the standard layout, only its first two axes are used, as pitch and roll.

## Deploy on Vercel

The game needs one service besides Vercel itself: a Redis database for the multiplayer rooms.
**No map, imagery or tile keys are needed:** the world is built from keyless open data (see
[Data sources](#data-sources-licences-and-credits)).

1. **Create the project.** On vercel.com choose *Add New… → Project* and import this Git
   repository. Vercel detects Next.js; keep the default build settings (`npm install`,
   `npm run build`). Node.js 22 or later is required (`engines.node` is `>=22`). Fluid Compute
   must be on; it is the default for new projects (Settings → Functions).
2. **Add Redis.** In the project, open *Storage* (or *Integrations → Marketplace*), choose
   **Upstash for Redis**, create a database, and connect it to the project for the Production
   and Preview environments (and Development if you use `vercel env pull`). This sets `REDIS_URL`
   and `KV_URL`, the TCP `rediss://` endpoint the server uses, along with Upstash's
   `KV_REST_API_*` variables, which this project does not need.
3. **Leave the other variables unset.** `NEXT_PUBLIC_WS_URL` is a local-development override and
   must not be set on Vercel. The `OPEN_SKIES_*` tuning variables in `.env.example` are optional.
4. **Deploy.** Push to the repository, or press *Deploy*. If you added Redis after the first
   deployment, redeploy: environment variables only reach new deployments.
5. **Check it.** Open the deployment, choose *Fly with friends → Create room*, then join from a
   second browser with the code or the share link (`/?room=CODE`). If the database is missing,
   the game says "Multiplayer isn't available on this server" and solo flight still works.

### How multiplayer works on Vercel

- **The socket.** The socket is the route `src/app/api/ws/route.ts`. It follows
  [Vercel Functions WebSockets](https://vercel.com/docs/functions/websockets): `await connection()`,
  then `upgradeWebSocket()` from `@vercel/functions`. A connection is pinned to one Function
  instance, and the platform closes it at the Function's maximum duration (`maxDuration = 300`
  s, the Hobby maximum).
- **Planned reconnect.** The server sends a `migrate` notice 30 s before that deadline and closes
  the socket itself at 295 s. The client then opens a new socket before the old one closes
  ("make before break"). It resumes its seat with its player id and secret, on whichever instance
  it lands, so players do not notice the switch.
- **Unexpected drops.** If a socket drops for any other reason, the client reconnects on its own
  with exponential backoff and jitter (first retry after 125–250 ms, then up to 10 s between
  attempts). The server keeps the seat for 15 s, so a quick reconnect resumes the same seat.
  While the connection is down, a banner says so.
- **Shared state.** Room state, seats and fan-out between instances live in Redis (ioredis over
  TCP, pub/sub), so players on different instances see each other.
- **Limits.** The server validates every message and caps message size. It rate-limits
  connections, room creation and API calls per IP, and expires empty rooms. Rooms hold up to 16
  players, and each client sends its state 15 times a second.

### Deployment Protection and previews

By default Vercel protects preview deployments with *Vercel Authentication* (Settings →
Deployment Protection). Only people signed in to Vercel with access to the project can open a
preview URL. Because the multiplayer socket is on the same origin (`/api/ws`), the same people are
the only ones who can join rooms on that preview. To fly with friends:

- use the production domain, which Standard Protection does not cover; or
- share a preview with a Shareable Link (the deployment's *Share* button); or
- turn off Vercel Authentication for previews.

For automated tests against a protected preview, no protection change is needed. Pull the
project's development variables (`vercel env pull .env.local --yes`), which include a short-lived
`VERCEL_OIDC_TOKEN`, and send it in the `x-vercel-trusted-oidc-idp-token` header, scoped to the
preview's origin. This is how this project's previews were tested. The Playwright suite runs
against a deployment through `PLAYWRIGHT_BASE_URL`, and against a preview the multiplayer test
forces its reconnect from the client, since a deployment has no test hooks. Never commit or print
the token.

Preview builds also load Vercel's toolbar. Its sources are allowed in the Content Security Policy
only on previews; set `VERCEL_PREVIEW_FEEDBACK_ENABLED=0` to turn it off.

## Local development

```bash
npm install
npm run dev            # http://localhost:3000 (the predev step copies Cesium's assets to public/cesium)
```

**Multiplayer locally.** `next dev` cannot upgrade WebSockets, so run the standalone server. It
uses the same room code:

```bash
npm run dev:ws                                         # ws://127.0.0.1:3101, rooms in memory
NEXT_PUBLIC_WS_URL=ws://localhost:3101 npm run dev     # in a second terminal (or put it in .env.local)
```

Set `REDIS_URL` for either process to share rooms through Redis instead of memory. Copy
`.env.example` to `.env.local` for local values. `.env*` files are git-ignored.

**Several dev servers at once.** `npm run dev:isolated -- <name> <port>` starts `next dev` with its
own `.next-<name>` build directory.

**Test switches in the URL:**
- `?e2e=1` exposes a read-only test hook (`window.__openSkies`).
- `&world=fixture` gives a deterministic offline scene around 10° N 30° W.
- `&world=offline` gives the bundled globe only.
- `&menu=1` keeps the main menu in e2e mode.

**Build scripts for generated assets.** Their outputs are committed:

| Command | What it builds |
|---|---|
| `npm run build:models` | The ten aircraft GLBs (`public/models/*.glb`) |
| `npm run build:landmarks` | The landmark GLBs and `src/data/landmarkModels.ts`, with every published-dimension check |
| `npm run build:thumbs -- --url http://localhost:3000` | Landmark thumbnails, rendered in the running app from our own scenery |
| `npm run build:gazetteer` | The offline place-name gazetteer |
| `npm run build:ocean-mask` | The land/sea mask from Natural Earth |

### Tests

| Command | What it runs |
|---|---|
| `npm run typecheck` / `npm run lint` | TypeScript (strict) / ESLint with zero warnings allowed |
| `npm test` | Unit tests (Vitest): flight model against published figures, coordinate maths, protocol, server, UI logic, landmark models |
| `npm run test:e2e` | Playwright: a `desktop` (1920×1080) and a `mobile` (390×844 touch) project. Starts `next dev` on port 3100 and the WebSocket dev server on 3109. Needs no internet (synthetic fixture world, stand-in servers) |
| `npm run test:e2e:live` | The `@live` tests on desktop against the real open-data servers. Includes a 10-minute flight with zero console errors, a visit to every landmark model, and a 5-minute F-16C flight from Nellis (take-off, Mach 1.2 at 28,000 ft in afterburner, both views, a 9 g pull, back to subsonic) |
| `PLAYWRIGHT_BASE_URL=https://… npx playwright test` | The suite against a deployment |

The browser tests render WebGL in software when there is no GPU. That is slow (a few frames per
second at 1080p), so the full default suite (150 tests over both projects) takes about 1.6 hours
on a 4-core machine, and the live suite about 30 minutes. The tests check simulated time and
state, never the frame rate.

## Data sources, licences and credits

The in-game **About & credits** screen (main menu → info button, or the pause menu) lists all of
this with links. The short attribution line is always on screen.

**World (all keyless):**

| Source | Used for | Licence |
|---|---|---|
| Terrain Tiles on AWS Open Data (Mapzen / Tilezen terrarium) | Terrain heights for rendering and collision | Open data with attribution; the upstream sources are SRTM, GMTED2010 and 3DEP (USGS), ETOPO1 (NOAA), EU-DEM (Copernicus), ArcticDEM, Geoscience Australia, LINZ, Kartverket, Environment Agency, INEGI, Open Government Licence – Canada, offene Daten Österreichs (full notices in `src/data/attributions.ts`) |
| EOxCloudless 2016 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016 & 2017) | Satellite imagery | CC BY 4.0 |
| OpenStreetMap, through OpenFreeMap vector tiles (OpenMapTiles schema) | Building footprints and heights; outlines and positions for the landmark models | ODbL 1.0 (© OpenStreetMap contributors); OpenMapTiles schema CC BY 4.0 |
| Natural Earth | Offline globe imagery (bundled with CesiumJS), land/sea mask, world map | Public domain |
| EGM96 geoid (NGA, via GeographicLib) | Mean sea level above the WGS84 ellipsoid | Public domain |

**Places and time:** GeoNames (CC BY 4.0) for place names, OurAirports (public domain) for
airports, and OpenStreetMap Nominatim (ODbL) for addresses. Nominatim is called only from the
server, at most once per second, cached, and never for type-ahead. Time zones come from
`@photostructure/tz-lookup` (CC0), with boundaries from timezone-boundary-builder (ODbL,
© OpenStreetMap contributors) and offsets from the IANA tz database through the browser.

**Aircraft and cockpits.** All ten aircraft and their cockpits are modelled by the Open Skies
project. They are procedural models built from published dimensions, three-views, manuals and
airport-planning documents (`scripts/build-models/aircraft`, `src/engine/render/cockpit`). No
suitably licensed third-party model with an interior was found; the searches (Sketchfab,
Poly Haven, Khronos samples, the FlightGear and BlenderKit catalogues and others) and the reason
each candidate was turned down are recorded in `src/data/modelCredits.ts` and on the credits
screen. For the jets, five CC0 artist's models (by the Sketchfab user mgg8) were downloaded only
to measure a few dimensions no source publishes, such as gear positions and the pilot's eye point.
Those numbers are marked as estimates in the data files; nothing from those models is shipped.
The civil liveries are neutral white and grey with no airline logos or registrations; the jets
are plain grey with no national or unit markings, and carry no weapons or stores. Type names only
identify the types depicted; the project is not affiliated with or endorsed by Cessna / Textron
Aviation, Diamond Aircraft, Airbus, Boeing, Lockheed Martin, Eurofighter, Sukhoi, or the engine
makers General Electric, Pratt & Whitney, Eurojet and UEC-Saturn.

**Landmarks.** 44 of the 50 landmarks are 3D models made by the Open Skies project
(`scripts/build-models/landmarks/models/<id>.ts`, built to `public/models/landmarks/<id>.glb`).
They follow published dimensions and are placed with OpenStreetMap outlines; no third-party 3D
model or photograph is used. Each model file lists its sources, and the credits screen shows them.
The six natural landmarks are the real terrain: Grand Canyon, Matterhorn, Table Mountain, Mount
Everest, Mount Fuji and Uluru. The landmark thumbnails are rendered in the game from our own
scenery and models.

**Software:** CesiumJS (Apache-2.0; no Cesium ion service is used), three.js, React, Next.js,
Zustand, Zod, ws, ioredis, earcut, pbf, @mapbox/vector-tile (MIT / ISC / BSD-3-Clause), and
`@vercel/functions` (Apache-2.0).

## Known limitations

- **Imagery** is the 2016 Sentinel-2 cloudless mosaic at about 10 m per pixel. It is blurry
  below about 500 m and shows the world as it was in 2016 (newer EOX vintages are not licensed
  for this use). The mosaic has visible seams between source scenes, most obvious on water (for
  example blocky colour patches in San Francisco Bay under the Golden Gate). The free endpoint has
  no uptime guarantee; when it or the terrain host fails, the game falls back to the bundled
  offline globe and says so.
- **Terrain** has a resolution of about 30 m. It is partly a surface model, so in places it
  includes tree canopy, smooths narrow gorges and puts mounds where buildings stand. Several
  landmarks correct it locally with terrain zones (Giza, Palm Jumeirah, Mont-Saint-Michel,
  Victoria Falls, Niagara, Christ the Redeemer and others). Other known gaps:
  - Mount Everest tops out near 8,740 m.
  - Ice sheets far away show bedrock.
  - Beyond 85° latitude the terrain is synthetic.
  - The terrain has no relief shading of its own; relief comes only from the imagery.
  - Low coastal land next to the sea is raised to 0 m.
  - Some published tiles have bad samples at certain zoom levels (no-data holes with ringing
    around them, single-sample needles). The game repairs the clear cases when it decodes a tile,
    but smaller ones remain, for example a 128 m spike in Hong Kong harbour, lobes of up to 90 m
    near Victoria Falls and a 120 m mound a few kilometres from the Taj Mahal. Patterns within
    3 samples of a tile edge are not checked.
- **Sky and haze** use our own two-layer haze model on top of Cesium's sky. At dusk, looking
  away from the sun from high altitude, the sky just above the horizon is too dark, the dusk haze
  colour does not change with the view direction, and from altitude a thin bright line can show
  above the haze.
- **Water** is drawn on the open sea only; lakes and rivers have none, except the waterfall models.
- **Buildings** are OpenStreetMap footprints extruded to their mapped heights, with flat roofs and
  no textures. Their quality follows the local OSM mapping.
- **Landmark models** are simplified, and each model file lists its estimates. Notably:
  - At Iguazu the falls follow the mapped brink (the Devil's Throat, the Argentine arc,
    San Martín to Bossetti and the Brazilian falls) as continuous curtains, without the real gaps
    of rock and forest between them. No source gives the water level below each fall, so the
    whole lower river is one level and every fall drops 82 m.
  - Hollywood's orientation comes from the terrain contour (no outline of the letters is mapped),
    and some secondary heights (Chichén Itzá, Angkor, Forbidden City) are estimates.
  - Santorini's cave houses are generated, not mapped.
  - Petra's Siq is modelled rock, because the elevation data has no canyon; its walls look
    blocky rather than like natural rock.
- **Local time** uses civil time zones, looked up offline. About 0.7 % of places get the wrong UTC
  offset. Known cases:
  - Petra is one hour off in winter.
  - Pago Pago shows the wrong date.
  - Easter Island and Porto Santo get nautical time.
- **Performance** adapts streaming and detail to the device. The frame-rate targets (60 fps on a
  mid-range laptop, 30 fps on a recent phone) have **not been measured on real devices**. All
  measurements so far come from headless software rendering.
- **Input hardware** is only partly tested. Real gamepads were not tested; the tests use a fake
  Gamepad API. The on-screen keyboard behaviour (chat on phones) was not tested on real iOS or
  Android devices.
- **Aircraft systems** have the following gaps:
  - Autoflight, FMS, radios and fuel are not simulated, so those cockpit screens and windows are
    dark.
  - The DA62's certified 20,000 ft ceiling is not enforced.
  - Remote aircraft show gear, flaps and propellers, and a jet's nozzle and afterburner flame
    (worked out from its throttle against the MIL detent), but not control surfaces, spoilers,
    speedbrakes or drag chutes: the network state does not carry them.
- **Fighter jets** are approximations built from public figures:
  - The ceilings are 18–42 % too high, and the misses listed under [Aircraft](#aircraft)
    remain. Many top speeds and approach speeds were fitted, so their tests only guard them.
  - Without afterburner (MIL detent, accelerating level from Mach 0.8 at 36,089 ft) the F-16C
    holds Mach 1.07, although it is not on Wikipedia's list of supercruising aircraft (no source
    opened says it cannot supercruise). With its published drag
    (Yechout et al., Mach 1.05: 0.043) and the engine model, staying below Mach 1 would need 29 %
    less dry thrust at Mach 1 or more drag at Mach 1.0 than the published value at 1.05; NASA
    reports the F-16XL-2, with the same engine and a supersonic performance "far superior" to the
    standard F-16's, holding Mach 1.1 at 20,000 ft in MIL. The Typhoon's Mach 1.5 and the F-35A's
    Mach 1.2 are published (B) and fitted; the F/A-18E and Su-27 were fitted to stay below Mach 1
    at every altitude up to 50,000 ft only because neither is on that list (C). All four of these
    dry figures come from transonic drag fitted to them: the engine and drag-due-to-lift physics
    alone, with the earlier drag, meet none of the five dry targets (F-16C, F/A-18E, F-35A,
    Typhoon, Su-27: Mach 1.11, 1.01, 1.02, 1.61 and 1.04 at 36,089 ft).
  - The dry thrust comes from Mattingly's textbook lapse with a ram-drag term, fitted to the
    F-16A's published engine table (NASA TP-1538), which ends at Mach 1.0: above Mach 1 the dry
    thrust of all five has no data behind it, and it is not data for these engines. Every
    supersonic drag value is fitted except the F-16C's at Mach 1.05, 1.5 and 2.0 (published, B);
    its Mach 1.1 and 1.2 values, which bracket its dry Mach of 1.07, are fitted to its 800 kt
    sea-level speed.
  - Figures no source publishes are estimates, marked in the data files: the −3 g negative limits
    (all but the Typhoon's), the F-35A's stall speeds, the gains and shaping of the control laws,
    the spool times of most engines, gear positions and the pilot's eye point (measured on
    artist's models), and the sounds' blade counts and spool speeds.
  - Not simulated: weapons, stores, radar and targeting (by design), fuel burn, pulling through
    the Su-27's limiter, and the canopy (it is closed whenever the engine runs).
  - The Su-27's two published top speeds disagree: Mach 2.35 at 11,000 m is about 809 kt
    calibrated, above its 1,400 km/h (756 kt) sea-level limit. Both are kept, so flying the
    published Mach 2.35 at 11,000 m sets off the overspeed warning (below about 12,100 m the
    756 kt limit comes before Mach 2.35).
  - The HUD shows OVER G at 95 % of the limit, so it also shows while the limiter holds 9 g.
  - Supersonic acceleration and landing rolls are not checked against published figures.
  - The models: the fuselages look slightly slender; the gear retracts about one hinge, not the
    real multi-axis linkage; the afterburner flame is a flickering mesh, without heat haze; the
    drag chute shows only as CHUTE on the HUD and is not drawn on the aircraft; under some light
    the grey paint looks dark.
  - The cockpits are simplified; displays for systems that are not simulated (the F-16's left
    MFD and UFC, the F/A-18E's UFCD, the right half of the F-35's panoramic display) are dark.
  - At Mach 2 the aircraft moves about 6 m per physics step, so collisions are checked along the
    swept path. That check costs 10 to 40 times the old one; it fits the tested budgets but has
    not been measured in a browser over dense city tiles.
- **Multiplayer** on the Hobby plan has these limits:
  - Every socket is replaced about every 5 minutes. The handover is planned and normally unseen.
  - After an unexpected drop, getting back can take up to about 10 s of backoff.
  - Previews are behind Deployment Protection (see above).
