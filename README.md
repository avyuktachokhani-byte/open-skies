# Open Skies

Open Skies is a multiplayer flight simulator that runs in the browser. Pick a real aircraft, start
anywhere on Earth and fly over real terrain, satellite imagery, OpenStreetMap buildings and our own
3D models of 50 famous places, alone or in a room with up to 15 friends. It works on desktop
(keyboard, mouse, gamepad) and on phones and tablets (on-screen controls).

- **Aircraft:** Cessna 172S, Diamond DA62, Airbus A320neo, Boeing 787-9 and Airbus A350-900.
  Their performance comes from published figures (stall and cruise speeds are unit-tested to within 5 %).
  The flight model runs at a fixed 120 Hz and covers lift, drag, thrust and weight, stall and
  recovery, the ISA atmosphere, flaps, gear, spoilers, wheel brakes, and ground handling. There
  are two handling modes: "Assisted" (the default) and "Realistic".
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

## Controls

Every key can be rebound in Settings → Controls. The pause menu's *Controls help* lists the same
controls in the game.

### Keyboard

| Key | Action |
|---|---|
| W / S | Pitch: W pushes the nose down, S pulls it up (the "Invert pitch" setting swaps them) |
| A / D | Roll left / right |
| Q / E | Rudder left / right (also steers the nose wheel) |
| Shift / Ctrl | Throttle up / down (also PageUp / PageDown and = / -) |
| F / V | Flaps down / up one notch |
| G | Landing gear |
| B | Wheel brakes while held; double tap sets the parking brake, a tap releases it |
| X | Spoilers / speedbrake |
| [ / ] | Pitch trim nose down / up (Realistic handling) |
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
- **Throttle slider (bottom left):** slide it, or tap the track to jump the lever there.
- **Buttons:** rudder left and right (hold), FLAPS up and down, GEAR, BRAKE (hold), PARK, SPLR
  (airliners), VIEW and MAP.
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
| Right stick up / down | Throttle up / down |
| A (Cross) | Landing gear |
| B (Circle) | Wheel brakes (two quick presses set the parking brake) |
| X (Square) | Spoilers |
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
| `npm run build:models` | The five aircraft GLBs (`public/models/*.glb`) |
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
| `npm run test:e2e:live` | The `@live` tests on desktop against the real open-data servers. Includes a 10-minute flight with zero console errors and a visit to every landmark model |
| `PLAYWRIGHT_BASE_URL=https://… npx playwright test` | The suite against a deployment |

The browser tests render WebGL in software when there is no GPU. That is slow (a few frames per
second at 1080p), so the full default suite takes about an hour. The tests check simulated time
and state, never the frame rate.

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

**Aircraft and cockpits.** All five aircraft and their cockpits are modelled by the Open Skies
project. They are procedural models built from published dimensions, manuals and airport-planning
documents (`scripts/build-models/aircraft`, `src/engine/render/cockpit`). No suitably licensed
third-party model with an interior was found; the search and the reasons are recorded in
`src/data/modelCredits.ts`. The liveries are neutral white and grey, with no airline logos or
registrations. Type names only identify the types depicted; the project is not affiliated with
Cessna / Textron Aviation, Diamond Aircraft, Airbus or Boeing.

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
  - Remote aircraft show gear, flaps and propellers, but not control surfaces or spoilers.
- **Multiplayer** on the Hobby plan has these limits:
  - Every socket is replaced about every 5 minutes. The handover is planned and normally unseen.
  - After an unexpected drop, getting back can take up to about 10 s of backoff.
  - Previews are behind Deployment Protection (see above).
