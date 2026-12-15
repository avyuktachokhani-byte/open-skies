/**
 * Multiplayer in the running game (engine subsystem). It owns the session's NetClient and:
 *  - joins / creates / leaves rooms (`connect`, `leave`; leaving returns to solo flight);
 *  - publishes the player's position, attitude, velocity, aircraft type, gear, flaps and thrust
 *    lever on every frame (NetClient sends at most 15 per second) and follows aircraft changes;
 *    nothing before the player's first flight (src/state/uiStore.ts `started`): a player who joins
 *    from the main menu is listed in the room but not shown to the others parked at the default
 *    start (they see "position not known yet") until they fly;
 *  - draws the other players' aircraft from the interpolated network states
 *    (render/RemoteAircraftRenderer.ts, nearest 15) with name tags (render/RemoteAircraftTags.ts);
 *  - keeps src/state/multiplayerStore.ts up to date for the UI (MultiplayerBridge below): status,
 *    room, player list, chat, host changes, "go to" requests, and a connection problem only when
 *    a reconnect takes longer than RECONNECT_NOTICE_MS (the reconnects that happen whenever the
 *    server moves a connection are never shown);
 *  - places the player behind a friend (`flyToFriend`).
 *
 * API (engine.multiplayer):
 *   connect({ nick, room } | { nick, create: { public } })   progress and failures go to the store
 *   leave()                     back to solo flight
 *   sendChat(text)              false when the text is empty / too long or there is no session
 *   gotoAll({ latDeg, lonDeg, label })   host only: sends everyone (the host included) to a place
 *   remotePlayers()             the other players with their interpolated position and distance
 *   flyToFriend(id)             spawns near and behind that player (see followSpawnRequest)
 *   client                      the NetClient, for anything else
 * "Go to" requests are carried out by the UI (src/components/multiplayer/goto.ts): it owns the
 * approach rule and what the menus show.
 */
import { AIRCRAFT_MODELS } from '@/data/modelManifest';
import { geodeticToEcef } from '@/lib/geo/ecef';
import { geodesicDirect } from '@/lib/geo/geodesic';
import { geoidUndulation } from '@/lib/geo/geoid';
import {
  type ChatMessage,
  type ErrorCode,
  type GotoMessage,
  type PlayerState,
  isRoomCode,
} from '@/shared/protocol';
import type { AircraftId, Vec3 } from '@/sim/types';
import { flightStore } from '@/state/flightStore';
import {
  type MultiplayerFailureCode,
  type MultiplayerState,
  multiplayerStore,
  type RosterEntry,
  SESSION_RESET,
  withChatLine,
  withNotice,
} from '@/state/multiplayerStore';
import { settingsStore } from '@/state/settingsStore';
import { uiStore } from '@/state/uiStore';
import type { EngineSubsystem } from '../Engine';
import type { OpenSkiesE2E } from '../e2eHook';
import { DEFAULT_SPAWN_AGL_M, type FlightSystem, type FlightTelemetry, type SpawnRequest, type SpawnResult } from '../flight/FlightSystem';
import { MAX_REMOTE_DRAWN, RemoteAircraftRenderer, type RemoteAircraftDraw } from '../render/RemoteAircraftRenderer';
import { formatRange, layoutTag, RemoteAircraftTags, type TagContent } from '../render/RemoteAircraftTags';
import type { GroundProbe } from '../world/ground';
import type { WorldViewer } from '../world/viewer';
import { NetClient, type NetPlayer, type NetRoom, type NetStatus, type NetStatusEvent, type SocketLike } from './netClient';
import type { PoseMode, RemotePose } from './snapshotBuffer';
import { defaultWsUrl } from './url';

/** A reconnect that lasts longer than this is shown to the player, ms. */
export const RECONNECT_NOTICE_MS = 2_000;
/** "Fly to friend": the lowest height above the ground the player is placed at, metres. */
export const FOLLOW_MIN_AGL_M = 300;
/** "Fly to friend": distance behind the friend, plus a margin for the size of both aircraft. */
export const FOLLOW_BASE_DISTANCE_M = 150;
const FOLLOW_SIZE_FACTOR = 4;
/** How long "Fly to friend" waits for the ground under the friend before using the default height, ms. */
const FOLLOW_GROUND_WAIT_MS = 8_000;
/** Name tags float this far above the top of the aircraft, metres. */
const TAG_CLEARANCE_M = 3;

const DEG = Math.PI / 180;

/* ------------------------------------------------------------------------------------------ *
 * Pure helpers (unit-tested in tests/unit/multiplayer)
 * ------------------------------------------------------------------------------------------ */

/**
 * The state this player publishes, from the flight telemetry, the velocity (m/s, north / east /
 * down) and the simulated time in milliseconds.
 */
export function playerStateFrom(
  telemetry: Pick<
    FlightTelemetry,
    | 'latDeg'
    | 'lonDeg'
    | 'altEllipsoidM'
    | 'headingDeg'
    | 'pitchDeg'
    | 'rollDeg'
    | 'aircraftId'
    | 'gearPos'
    | 'flapPos'
    | 'throttle'
    | 'onGround'
  >,
  velocityNED: Readonly<Vec3>,
  simTimeMs: number,
): PlayerState {
  return {
    lat: telemetry.latDeg,
    lon: telemetry.lonDeg,
    alt: telemetry.altEllipsoidM,
    heading: telemetry.headingDeg,
    pitch: telemetry.pitchDeg,
    roll: telemetry.rollDeg,
    vn: velocityNED[0],
    ve: velocityNED[1],
    vd: velocityNED[2],
    aircraft: telemetry.aircraftId,
    gear: telemetry.gearPos,
    flaps: telemetry.flapPos,
    throttle: telemetry.throttle,
    onGround: telemetry.onGround,
    t: simTimeMs,
  };
}

/** What decides whether this player's state goes to the room this frame. */
export interface ShareConditions {
  /** Connected to a room. */
  online: boolean;
  /** The aircraft is being placed (spawn in progress). */
  spawning: boolean;
  /** The flight store's spawn phase is 'ready' (placed and released). */
  spawnReady: boolean;
  /** The player has started flying (uiStore.started): false while still in the main menu before the first flight. */
  flying: boolean;
}

/**
 * Whether to send this player's state now: only online, once placed, and only after the first
 * flight has started (before it the aircraft only waits at the default start behind the menu).
 */
export function shouldShareState(conditions: ShareConditions): boolean {
  return conditions.online && !conditions.spawning && conditions.spawnReady && conditions.flying;
}

/** How far behind a friend "Fly to friend" places the player, metres: more for bigger aircraft. */
export function followDistanceM(friendAircraft: AircraftId, ownAircraft: AircraftId): number {
  return (
    FOLLOW_BASE_DISTANCE_M +
    FOLLOW_SIZE_FACTOR * (AIRCRAFT_MODELS[friendAircraft].boundingRadiusM + AIRCRAFT_MODELS[ownAircraft].boundingRadiusM)
  );
}

/**
 * Where "Fly to friend" puts the player: `distanceM` behind the friend along the friend's
 * heading, on the same heading, flying. Height: the friend's own height above the ground when
 * that is known and at least FOLLOW_MIN_AGL_M, else FOLLOW_MIN_AGL_M (or the standard 600 m when
 * the ground under the friend is unknown). The engine's air spawn measures that height from the
 * highest ground around and ahead of the point, so the result is never lower than the friend
 * and never in the terrain.
 * @param groundM ellipsoidal height of the ground under the friend, null when unknown.
 */
export function followSpawnRequest(
  friend: { latDeg: number; lonDeg: number; altM: number; headingDeg: number },
  distanceM: number,
  groundM: number | null,
): SpawnRequest {
  const behind = geodesicDirect(friend.latDeg, friend.lonDeg, (friend.headingDeg + 180) % 360, distanceM);
  const aglM = groundM === null ? DEFAULT_SPAWN_AGL_M : Math.max(FOLLOW_MIN_AGL_M, friend.altM - groundM);
  return {
    latDeg: behind.latDeg,
    lonDeg: behind.lonDeg,
    headingDeg: ((friend.headingDeg % 360) + 360) % 360,
    mode: 'air',
    aglM: Math.min(aglM, 12_000),
  };
}

/** The store's view of the roster. */
export function rosterOf(players: readonly NetPlayer[]): RosterEntry[] {
  return players.map((player) => ({
    id: player.id,
    nick: player.nick,
    aircraft: player.aircraft,
    isHost: player.isHost,
    isYou: player.isYou,
  }));
}

/** Players in `next` that were not in `previous`, and the other way round (yourself excluded). */
export function rosterChanges(
  previous: readonly RosterEntry[],
  next: readonly RosterEntry[],
): { joined: RosterEntry[]; left: RosterEntry[] } {
  const before = new Set(previous.map((player) => player.id));
  const after = new Set(next.map((player) => player.id));
  return {
    joined: next.filter((player) => !player.isYou && !before.has(player.id)),
    left: previous.filter((player) => !player.isYou && !after.has(player.id)),
  };
}

/* ------------------------------------------------------------------------------------------ *
 * NetClient events -> multiplayerStore
 * ------------------------------------------------------------------------------------------ */

type StoreApi = {
  getState(): MultiplayerState;
  setState(partial: Partial<MultiplayerState> | ((state: MultiplayerState) => Partial<MultiplayerState>)): void;
};

/** The events of NetClient the bridge listens to. */
type BridgeClient = Pick<NetClient, 'on'>;

/**
 * Translates the client's events into the store the UI reads. Keeps short reconnects invisible:
 * the phase stays 'online' and `connectionProblem` is set only after RECONNECT_NOTICE_MS.
 */
export class MultiplayerBridge {
  private readonly unsubscribe: (() => void)[];
  private problemTimer: ReturnType<typeof setTimeout> | null = null;
  /** The room code of the attempt or session, for messages like "There is no room ABC234". */
  private roomCode: string | null = null;
  private systemLines = 0;
  /** The first player list of a session only sets the scene: no "joined" lines for it. */
  private rosterKnown = false;

  constructor(
    client: BridgeClient,
    private readonly store: StoreApi = multiplayerStore,
    private readonly now: () => number = Date.now,
  ) {
    this.unsubscribe = [
      client.on('status', (event) => this.onStatus(event)),
      client.on('room', (room) => this.onRoom(room)),
      client.on('players', (players) => this.onPlayers(players)),
      client.on('chat', (message) => this.onChat(message)),
      client.on('goto', (message) => this.onGoto(message)),
      client.on('error', (error) => this.onError(error)),
    ];
  }

  /** Called when the player starts an attempt (the code is null when creating a room). */
  attempt(roomCode: string | null): void {
    this.roomCode = roomCode;
    this.rosterKnown = false;
    this.store.setState({ ...SESSION_RESET, phase: 'connecting', failure: null });
  }

  dispose(): void {
    this.clearProblemTimer();
    for (const unsubscribe of this.unsubscribe) {
      unsubscribe();
    }
  }

  private onStatus(event: NetStatusEvent): void {
    switch (event.status) {
      case 'connecting':
        if (this.store.getState().phase !== 'online') {
          this.store.setState({ phase: 'connecting', failure: null });
        }
        return;
      case 'online':
        this.clearProblemTimer();
        this.store.setState({ phase: 'online', failure: null, connectionProblem: null });
        return;
      case 'reconnecting': {
        if (this.problemTimer === null && this.store.getState().connectionProblem === null) {
          const problem = event.reason === 'unreachable' ? 'unreachable' : 'connection-lost';
          this.problemTimer = setTimeout(() => {
            this.problemTimer = null;
            this.store.setState({ connectionProblem: problem });
          }, RECONNECT_NOTICE_MS);
        }
        return;
      }
      case 'offline': {
        this.clearProblemTimer();
        const wasOnline = this.store.getState().phase === 'online';
        this.rosterKnown = false;
        if (event.reason === 'left' || event.reason === undefined) {
          this.store.setState({ ...SESSION_RESET, phase: 'solo', failure: null });
          return;
        }
        const code: MultiplayerFailureCode =
          event.reason === 'connection-lost' || event.reason === 'unreachable' ? 'unreachable' : event.reason;
        this.store.setState({
          ...SESSION_RESET,
          phase: 'failed',
          failure: {
            code,
            ...(event.message !== undefined ? { serverMessage: event.message } : {}),
            ...(this.roomCode !== null ? { roomCode: this.roomCode } : {}),
          },
        });
        if (wasOnline) {
          // A session that ended in flight says so on screen (the panel went with it).
          this.store.setState((state) => withNotice(state, 'You are no longer in the room. You are flying solo.', 'warn'));
        }
        return;
      }
      case 'idle':
        return;
    }
  }

  private onRoom(room: NetRoom | null): void {
    const previous = this.store.getState().room;
    if (room === null) {
      this.store.setState({ room: null });
      return;
    }
    this.roomCode = room.code;
    this.store.setState({
      room: { code: room.code, isPublic: room.public, hostId: room.hostId, you: room.you, isHost: room.isHost },
    });
    if (previous !== null && previous.code === room.code && previous.hostId !== room.hostId) {
      // NetClient announces the room before the roster; the new host is already in the roster.
      const hostNick = this.store.getState().players.find((player) => player.id === room.hostId)?.nick ?? 'Another player';
      const text = room.isHost ? 'You are now the host.' : `${hostNick} is now the host.`;
      this.store.setState((state) => ({ ...this.systemLine(state, text), ...withNotice(state, text) }));
    }
  }

  private onPlayers(players: readonly NetPlayer[]): void {
    const next = rosterOf(players);
    const state = this.store.getState();
    if (!this.rosterKnown) {
      this.rosterKnown = next.some((player) => player.isYou);
      this.store.setState({ players: next });
      return;
    }
    const { joined, left } = rosterChanges(state.players, next);
    this.store.setState({ players: next });
    for (const player of joined) {
      this.store.setState((current) => ({ ...this.systemLine(current, `${player.nick} joined.`), ...withNotice(current, `${player.nick} joined the room.`) }));
    }
    for (const player of left) {
      this.store.setState((current) => ({ ...this.systemLine(current, `${player.nick} left.`), ...withNotice(current, `${player.nick} left the room.`) }));
    }
  }

  private onChat(message: ChatMessage): void {
    const you = this.store.getState().room?.you;
    this.store.setState((state) =>
      withChatLine(state, {
        key: `c${message.seq}`,
        kind: 'chat',
        fromId: message.from,
        nick: message.nick,
        text: message.text,
        ts: message.ts,
        mine: message.from === you,
      }),
    );
  }

  private onGoto(message: GotoMessage): void {
    const label = message.label === '' ? 'a place' : message.label;
    const you = this.store.getState().room?.you;
    const text = message.from === you ? `You sent everyone to ${label}.` : `${message.nick} sent everyone to ${label}.`;
    this.store.setState((state) => ({
      ...this.systemLine(state, text),
      ...withNotice(state, text),
      lastGoto: {
        seq: message.seq,
        fromId: message.from,
        nick: message.nick,
        latDeg: message.lat,
        lonDeg: message.lon,
        label: message.label,
      },
    }));
  }

  private onError(error: { code: ErrorCode; message: string; fatal: boolean }): void {
    if (error.fatal) {
      // The offline status that follows carries the reason.
      return;
    }
    const text =
      error.code === 'rate-limited'
        ? 'Too many messages at once. Wait a moment and try again.'
        : error.code === 'not-host'
          ? 'Only the host can send everyone somewhere.'
          : null;
    if (text !== null) {
      this.store.setState((state) => withNotice(state, text, 'warn'));
    }
  }

  private systemLine(state: MultiplayerState, text: string): Partial<MultiplayerState> {
    this.systemLines += 1;
    return withChatLine(state, { key: `s${this.systemLines}`, kind: 'system', text, ts: this.now(), mine: false });
  }

  private clearProblemTimer(): void {
    if (this.problemTimer !== null) {
      clearTimeout(this.problemTimer);
      this.problemTimer = null;
    }
    if (this.store.getState().connectionProblem !== null) {
      this.store.setState({ connectionProblem: null });
    }
  }
}

/* ------------------------------------------------------------------------------------------ *
 * The subsystem
 * ------------------------------------------------------------------------------------------ */

/** Joining a room by code, or creating one. */
export type JoinRequest = { nick: string; room: string } | { nick: string; create: { public: boolean } };

/** Another player as the UI and the maps see them this frame. */
export interface RemotePlayerView {
  id: string;
  nick: string;
  aircraft: AircraftId;
  isHost: boolean;
  latDeg: number;
  lonDeg: number;
  /** Ellipsoidal height, metres. */
  altM: number;
  /** Height above mean sea level, metres. */
  altMslM: number;
  headingDeg: number;
  /** Straight-line distance from this player's aircraft, metres. */
  distanceM: number;
  /** How the pose was obtained (see SnapshotBuffer). */
  mode: PoseMode;
  /** Drawn this frame (one of the nearest MAX_REMOTE_DRAWN). */
  drawn: boolean;
}

export interface MultiplayerSystemDeps {
  viewer: WorldViewer;
  flight: FlightSystem;
  ground: GroundProbe;
  /** Simulated seconds since the engine started. */
  simTimeS: () => number;
  /** The WebSocket URL (default: NEXT_PUBLIC_WS_URL or the page's own /api/ws). */
  wsUrl?: () => string;
}

export interface MultiplayerE2E {
  /** The URL the client connects to. */
  readonly wsUrl: string;
  readonly status: NetStatus;
  readonly room: NetRoom | null;
  /** The other players with their interpolated pose this frame, plus where their model is on screen. */
  readonly remotes: (RemotePlayerView & {
    modelShown: boolean;
    tag: { visible: boolean; text: string } | null;
    onScreen: { x: number; y: number; insideViewport: boolean } | null;
  })[];
  /** Every status the client went through: [status, reason, ms since the hook was installed]. */
  readonly statusLog: [NetStatus, string, number][];
  /** "joined:<id>" / "left:<id>" for every roster change seen by the client. */
  readonly rosterLog: string[];
  /** Hides or shows the other players' aircraft (pixel comparisons). */
  setRemotesVisible(visible: boolean): void;
  /**
   * Closes the connection in use from this side, without the client being told (a dropped
   * connection where the dev server's fault-injection hook is not available). False when there is none.
   */
  dropConnection(): boolean;
}

declare module '../e2eHook' {
  interface OpenSkiesE2E {
    /** The multiplayer system (engine/net/MultiplayerSystem.ts). */
    multiplayer?: MultiplayerE2E;
  }
}

interface Sampled {
  player: NetPlayer;
  pose: RemotePose;
  ecef: Vec3;
  distanceM: number;
}

export class MultiplayerSystem implements EngineSubsystem {
  readonly name = 'multiplayer';
  readonly client: NetClient;

  private readonly bridge: MultiplayerBridge;
  private readonly renderer: RemoteAircraftRenderer;
  private readonly tags: RemoteAircraftTags;
  private readonly cleanups: (() => void)[] = [];
  private readonly poses = new Map<string, RemotePose>();
  private sampled: Sampled[] = [];
  private views: RemotePlayerView[] = [];
  private lastSentT = Number.NEGATIVE_INFINITY;
  /** flyToFriend is waiting for the ground before it places the aircraft: nothing is sent meanwhile. */
  private placingNearFriend = false;
  /** The socket opened last (e2e `dropConnection`). */
  private lastSocket: SocketLike | null = null;
  private disposed = false;
  private readonly wsUrl: () => string;

  constructor(private readonly deps: MultiplayerSystemDeps) {
    this.wsUrl = deps.wsUrl ?? defaultWsUrl;
    this.client = new NetClient({
      createSocket: (url) => {
        const socket = new WebSocket(url) as unknown as SocketLike;
        this.lastSocket = socket;
        return socket;
      },
    });
    this.bridge = new MultiplayerBridge(this.client);
    this.renderer = new RemoteAircraftRenderer(deps.viewer.scene);
    this.tags = new RemoteAircraftTags(deps.viewer.container, deps.viewer.canvas.parentElement);

    // A player who leaves forgets their model at once.
    this.cleanups.push(
      this.client.on('players', (players) => {
        const ids = new Set(players.filter((player) => !player.isYou).map((player) => player.id));
        this.renderer.retain(ids);
        for (const id of [...this.poses.keys()]) {
          if (!ids.has(id)) {
            this.poses.delete(id);
          }
        }
      }),
      // A new aircraft type is announced at once, not only with the next state.
      flightStore.subscribe((state, previous) => {
        if (state.aircraftId !== previous.aircraftId && this.client.room !== null) {
          this.client.setAircraft(state.aircraftId);
        }
      }),
    );
    // Name tags are placed after the scene has rendered, with the camera that drew it.
    const removePostRender = deps.viewer.scene.postRender.addEventListener(() => this.placeTags());
    this.cleanups.push(removePostRender);
    // Closing the tab leaves the room at once instead of after the seat's grace period.
    const onPageHide = () => this.client.leave();
    window.addEventListener('pagehide', onPageHide);
    this.cleanups.push(() => window.removeEventListener('pagehide', onPageHide));
  }

  /** Joins a room by code or creates one, with the current aircraft. Progress goes to the store. */
  connect(request: JoinRequest): void {
    if (this.disposed) {
      return;
    }
    const room = 'room' in request ? request.room.trim().toUpperCase() : null;
    this.bridge.attempt(room);
    if (room !== null && !isRoomCode(room)) {
      multiplayerStore.setState({ phase: 'failed', failure: { code: 'room-not-found', roomCode: room } });
      return;
    }
    if ('room' in request && room !== null) {
      this.client.connect({ url: this.wsUrl(), nick: request.nick, aircraft: this.deps.flight.aircraftId, room });
    } else if ('create' in request) {
      this.client.connect({ url: this.wsUrl(), nick: request.nick, aircraft: this.deps.flight.aircraftId, create: request.create });
    }
  }

  /** Leaves the room (or stops trying to join): back to solo flight. */
  leave(): void {
    this.client.leave();
  }

  sendChat(text: string): boolean {
    return this.client.sendChat(text);
  }

  /** Host only: sends everyone in the room, the host included, to a place. */
  gotoAll(target: { latDeg: number; lonDeg: number; label: string }): boolean {
    return this.client.gotoAll({ lat: target.latDeg, lon: target.lonDeg, label: target.label });
  }

  /** The other players whose position is known, nearest first. */
  remotePlayers(): readonly RemotePlayerView[] {
    return this.views;
  }

  /**
   * Places this player near and behind another one, on the same heading, at a safe height
   * (followSpawnRequest). Resolves with the spawn result, or null when that player's position
   * is not known.
   */
  async flyToFriend(id: string): Promise<SpawnResult | null> {
    const friend = this.views.find((view) => view.id === id);
    if (friend === undefined) {
      return null;
    }
    const ground = this.deps.ground;
    const lat = friend.latDeg * DEG;
    const lon = friend.lonDeg * DEG;
    // The aircraft is about to move: the room is not told where it was in the meantime (for a
    // player coming from the main menu, the default start).
    this.placingNearFriend = true;
    try {
      const loaded = await Promise.race([
        ground.ensureLoaded(lat, lon, 200),
        new Promise<false>((resolve) => setTimeout(() => resolve(false), FOLLOW_GROUND_WAIT_MS)),
      ]);
      // Where the friend is by now (they kept flying while the ground loaded).
      const latest = this.views.find((view) => view.id === id) ?? friend;
      const groundM = loaded ? (ground.sampleHeight(latest.latDeg * DEG, latest.lonDeg * DEG) ?? null) : null;
      const request = followSpawnRequest(latest, followDistanceM(latest.aircraft, this.deps.flight.aircraftId), groundM);
      // spawn() marks the flight as spawning at once, which keeps the state back from here on.
      return await this.deps.flight.spawn(request);
    } finally {
      this.placingNearFriend = false;
    }
  }

  frame(dtReal: number): void {
    if (this.disposed) {
      return;
    }
    this.publish();
    this.sampleRemotes();
    const draws: RemoteAircraftDraw[] = [];
    for (const entry of this.sampled.slice(0, MAX_REMOTE_DRAWN)) {
      const { pose } = entry;
      draws.push({
        id: entry.player.id,
        aircraft: pose.aircraft,
        latDeg: pose.lat,
        lonDeg: pose.lon,
        altM: pose.alt,
        headingDeg: pose.heading,
        pitchDeg: pose.pitch,
        rollDeg: pose.roll,
        gear: pose.gear,
        flaps: pose.flaps,
        throttle: pose.throttle,
      });
    }
    this.renderer.update(draws, dtReal);
  }

  /** Adds `multiplayer` to the e2e hook. @returns the function that removes it. */
  installE2E(hook: OpenSkiesE2E): () => void {
    const started = performance.now();
    const statusLog: [NetStatus, string, number][] = [];
    const rosterLog: string[] = [];
    let known = new Set<string>();
    const offStatus = this.client.on('status', (event) => {
      statusLog.push([event.status, event.reason ?? '', Math.round(performance.now() - started)]);
    });
    const offPlayers = this.client.on('players', (players) => {
      const ids = new Set(players.map((player) => player.id));
      for (const id of ids) {
        if (!known.has(id)) {
          rosterLog.push(`joined:${id}`);
        }
      }
      for (const id of known) {
        if (!ids.has(id)) {
          rosterLog.push(`left:${id}`);
        }
      }
      known = ids;
    });
    // Arrow functions keep `this`; the hook reads them through getters (live values).
    const wsUrl = () => this.wsUrl();
    const status = () => this.client.status;
    const room = () => this.client.room;
    const remotes = () => {
      const canvas = this.deps.viewer.canvas;
      return this.views.map((view) => {
        const projected = this.renderer.project(view.latDeg, view.lonDeg, view.altM, 0);
        const tag = this.tags.element.querySelector<HTMLElement>(`[data-player="${CSS.escape(view.id)}"]`);
        return {
          ...view,
          modelShown: this.renderer.isShown(view.id),
          tag: tag === null ? null : { visible: tag.style.display !== 'none', text: tag.textContent ?? '' },
          onScreen:
            projected.screen === null || !projected.inFront
              ? null
              : {
                  x: projected.screen.x,
                  y: projected.screen.y,
                  insideViewport:
                    projected.screen.x >= 0 &&
                    projected.screen.x <= canvas.clientWidth &&
                    projected.screen.y >= 0 &&
                    projected.screen.y <= canvas.clientHeight,
                },
        };
      });
    };
    const api: MultiplayerE2E = {
      get wsUrl() {
        return wsUrl();
      },
      get status() {
        return status();
      },
      get room() {
        return room();
      },
      get remotes() {
        return remotes();
      },
      statusLog,
      rosterLog,
      setRemotesVisible: (visible) => {
        this.renderer.setVisible(visible);
      },
      dropConnection: () => {
        const socket = this.lastSocket;
        if (socket === null || socket.readyState !== 1) {
          return false;
        }
        socket.close(1000, 'test');
        return true;
      },
    };
    hook.multiplayer = api;
    return () => {
      offStatus();
      offPlayers();
      if (hook.multiplayer === api) {
        delete hook.multiplayer;
      }
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.client.leave();
    for (const cleanup of this.cleanups.splice(0)) {
      cleanup();
    }
    this.bridge.dispose();
    this.renderer.dispose();
    this.tags.dispose();
    multiplayerStore.setState((state) => ({ ...SESSION_RESET, phase: state.phase === 'failed' ? 'failed' : 'solo' }));
  }

  // ---------------------------------------------------------------------------------------

  /** Sends this player's state when it has moved on in simulated time (NetClient limits the rate). */
  private publish(): void {
    const { flight } = this.deps;
    const share = shouldShareState({
      online: this.client.status === 'online',
      spawning: flight.spawning || this.placingNearFriend,
      spawnReady: flightStore.getState().spawn.phase === 'ready',
      flying: uiStore.getState().started,
    });
    if (!share) {
      return;
    }
    const tMs = this.deps.simTimeS() * 1000;
    if (!(tMs > this.lastSentT)) {
      // Paused: nothing new to tell (receivers hold the last pose).
      return;
    }
    const state = playerStateFrom(flight.telemetry, flight.worldFocus.velocityNED, tMs);
    if (this.client.sendState(state)) {
      this.lastSentT = tMs;
    }
  }

  /** Interpolated poses of the other players for this frame, nearest first. */
  private sampleRemotes(): void {
    const own = this.deps.flight.state.pos;
    const sampled: Sampled[] = [];
    for (const player of this.client.players) {
      if (player.isYou) {
        continue;
      }
      let pose = this.poses.get(player.id);
      if (pose === undefined) {
        pose = {} as RemotePose;
      }
      if (this.client.samplePlayer(player.id, pose) === null) {
        continue;
      }
      this.poses.set(player.id, pose);
      const ecef = geodeticToEcef(pose.lat * DEG, pose.lon * DEG, pose.alt, [0, 0, 0]);
      sampled.push({
        player,
        pose,
        ecef,
        distanceM: Math.hypot(ecef[0] - own[0], ecef[1] - own[1], ecef[2] - own[2]),
      });
    }
    sampled.sort((a, b) => a.distanceM - b.distanceM);
    this.sampled = sampled;
    this.views = sampled.map((entry, index) => ({
      id: entry.player.id,
      nick: entry.player.nick,
      aircraft: entry.pose.aircraft,
      isHost: entry.player.isHost,
      latDeg: entry.pose.lat,
      lonDeg: entry.pose.lon,
      altM: entry.pose.alt,
      altMslM: entry.pose.alt - geoidUndulation(entry.pose.lat, entry.pose.lon),
      headingDeg: entry.pose.heading,
      distanceM: entry.distanceM,
      mode: entry.pose.mode,
      drawn: index < MAX_REMOTE_DRAWN,
    }));
  }

  /** Positions the name tags for the frame just rendered. */
  private placeTags(): void {
    if (this.disposed) {
      return;
    }
    const canvas = this.deps.viewer.canvas;
    const units = settingsStore.getState().units;
    const drawn = this.sampled.slice(0, MAX_REMOTE_DRAWN);
    const contents: TagContent[] = [];
    // Farthest first: nearer tags are painted over them.
    for (let index = drawn.length - 1; index >= 0; index -= 1) {
      const entry = drawn[index];
      const radius = AIRCRAFT_MODELS[entry.pose.aircraft].boundingRadiusM;
      const projected = this.renderer.project(entry.pose.lat, entry.pose.lon, entry.pose.alt, radius * 0.6 + TAG_CLEARANCE_M);
      const layout = this.renderer.isShown(entry.player.id)
        ? layoutTag({
            screen: projected.screen,
            inFront: projected.inFront,
            cameraDistanceM: projected.cameraDistanceM,
            viewportWidth: canvas.clientWidth,
            viewportHeight: canvas.clientHeight,
          })
        : layoutTag({ screen: null, inFront: false, cameraDistanceM: Infinity, viewportWidth: 0, viewportHeight: 0 });
      contents.push({ id: entry.player.id, name: entry.player.nick, range: formatRange(entry.distanceM, units), layout });
    }
    this.tags.update(contents);
  }
}
