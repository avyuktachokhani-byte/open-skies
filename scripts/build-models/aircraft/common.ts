/**
 * Shared scaffolding for the five aircraft builders: a `Model` plus the bookkeeping that
 * becomes `src/data/modelManifest.ts` (animatable nodes, pivots, hinge axes, ranges).
 */

import { AIRCRAFT_DATA, AIRCRAFT_DIMENSIONS } from '../../../src/sim/aircraft/data';
import type { AircraftData, AircraftId } from '../../../src/sim/types';
import type { AircraftDimensions } from '../../../src/sim/aircraft/data/stance';
import { AIRCRAFT_PALETTE, type Palette } from '../lib/materials';
import { Model } from '../lib/model';
import { Soup } from '../lib/soup';
import { fromBody, type V3 } from '../lib/vec';
import { mirrorDevice, type BuiltDevice } from './parts/surface';

export interface ManifestHinge {
  node: string;
  pivot: V3;
  axis: V3;
  minDeg: number;
  maxDeg: number;
}

export interface ManifestGearLeg {
  node: string;
  id: 'nose' | 'mainL' | 'mainR';
  pivot: V3;
  retractAxis: V3;
  retractAngleDeg: number;
}

export interface ManifestProp {
  node: string;
  hub: V3;
  axis: V3;
}

/**
 * How a fighter's control surface follows the commands: degrees of deflection per unit of each
 * input, summed and clamped to the hinge range. pitch: elevator command (+ = stick back); roll:
 * aileron command (+ = roll right); yaw: rudder command (+ = nose right); flap: per degree of
 * flap (AircraftSpec.flaps); speedbrake: per unit of speedbrake extension; lef: per degree of
 * leading-edge flap (Telemetry.lefDeg).
 */
export interface SurfaceGains {
  pitch?: number;
  roll?: number;
  yaw?: number;
  flap?: number;
  speedbrake?: number;
  lef?: number;
}

export interface ManifestSurface extends ManifestHinge {
  gains: SurfaceGains;
}

export interface ManifestPetal {
  node: string;
  /** Petal hinge on the nozzle's hinge ring. */
  pivot: V3;
  /** A positive angle opens the petal (its trailing edge moves away from the nozzle axis). */
  axis: V3;
}

export interface ManifestNozzle {
  /** Index into AircraftData.geometry.engines. */
  engine: number;
  petals: ManifestPetal[];
  /** Nozzle opening (Telemetry.nozzle, 0..1) at which the petals were modelled (rest pose). */
  restOpening: number;
  /** Petal rotation per unit of opening away from the rest opening, degrees. */
  degPerUnit: number;
  /** Afterburner flame node: hidden unless the afterburner burns; origin at the nozzle exit, flame along -Z. */
  flame: { node: string; origin: V3 };
}

export interface ManifestDoor {
  node: string;
  pivot: V3;
  axis: V3;
  /** Which leg the door belongs to: it opens as that leg extends. */
  leg: 'nose' | 'mainL' | 'mainR';
  openDeg: number;
}

export interface FighterManifestEntry {
  /** Every moving aerodynamic surface (flaperons, ailerons, flaps, slats, stabilators, canards, rudders, speedbrakes). */
  surfaces: ManifestSurface[];
  nozzles: ManifestNozzle[];
  /** The opening part of the canopy; positive opens, 0..maxDeg. */
  canopy: ManifestHinge;
  gearDoors: ManifestDoor[];
}

export interface AircraftManifestEntry {
  props: ManifestProp[];
  gearRetractable: boolean;
  gear: ManifestGearLeg[];
  flaps: ManifestHinge[];
  ailerons: ManifestHinge[];
  elevators: ManifestHinge[];
  rudder: ManifestHinge;
  spoilers: ManifestHinge[];
  /** Fighters only: their surfaces move by mixed commands, and they have nozzles, a canopy and gear doors. */
  fighter?: FighterManifestEntry;
}

export type HingeKind = 'flaps' | 'ailerons' | 'elevators' | 'spoilers';

function round(v: V3, digits = 4): V3 {
  const k = Math.pow(10, digits);
  return [Math.round(v[0] * k) / k + 0, Math.round(v[1] * k) / k + 0, Math.round(v[2] * k) / k + 0];
}

export class AircraftBuild {
  readonly model: Model;
  readonly data: AircraftData;
  readonly dims: AircraftDimensions;
  private readonly props: ManifestProp[] = [];
  private readonly gear: ManifestGearLeg[] = [];
  private readonly hinges: Record<HingeKind, ManifestHinge[]> = { flaps: [], ailerons: [], elevators: [], spoilers: [] };
  private rudder: ManifestHinge | null = null;
  private readonly surfaces: ManifestSurface[] = [];
  private readonly nozzles: ManifestNozzle[] = [];
  private readonly doors: ManifestDoor[] = [];
  private canopy: ManifestHinge | null = null;

  constructor(
    readonly id: AircraftId,
    palette: Palette = AIRCRAFT_PALETTE,
  ) {
    this.model = new Model(id, palette);
    this.data = AIRCRAFT_DATA[id];
    this.dims = AIRCRAFT_DIMENSIONS[id];
  }

  /** Model-frame z of a point `station` metres aft of the nose tip. */
  z(station: number): number {
    return this.dims.stance.cgStationM - station;
  }

  /** Hull point from the data file, in the model frame. */
  hull(id: string): V3 {
    const h = this.data.geometry.hull.find((p) => p.id === id);
    if (!h) throw new Error(`${this.id}: no hull point ${id}`);
    return fromBody(h.pos);
  }

  /** Gear contact point (full extension) from the data file, in the model frame. */
  gearContact(id: 'nose' | 'mainL' | 'mainR'): V3 {
    const g = this.data.geometry.gear.find((p) => p.id === id);
    if (!g) throw new Error(`${this.id}: no gear ${id}`);
    return fromBody(g.pos);
  }

  engine(index: number): V3 {
    return fromBody(this.data.geometry.engines[index]);
  }

  fixed(parts: Map<string, Soup> | Record<string, Soup>, creaseDeg = 40): void {
    this.model.add('root', parts, creaseDeg);
  }

  /** Register a hinged surface built for the left side (or the centreline). */
  hinge(kind: HingeKind, d: BuiltDevice, minDeg: number, maxDeg: number, creaseDeg = 40): void {
    const node = this.model.node(d.node, d.pivot);
    this.model.add(node, d.parts, creaseDeg);
    this.hinges[kind].push({ node: d.node, pivot: round(d.pivot), axis: round(d.axis, 5), minDeg, maxDeg });
  }

  /** Register a left-side hinged surface and its mirror image (`_l` -> `_r`). */
  hingePair(kind: HingeKind, left: BuiltDevice, minDeg: number, maxDeg: number): void {
    if (!left.node.includes('_l')) throw new Error(`left device name must contain _l: ${left.node}`);
    this.hinge(kind, left, minDeg, maxDeg);
    this.hinge(kind, mirrorDevice(left, left.node.replace('_l', '_r')), minDeg, maxDeg);
  }

  setRudder(d: BuiltDevice, minDeg: number, maxDeg: number): void {
    const node = this.model.node(d.node, d.pivot);
    this.model.add(node, d.parts);
    this.rudder = { node: d.node, pivot: round(d.pivot), axis: round(d.axis, 5), minDeg, maxDeg };
  }

  addProp(index: number, hub: V3, parts: Map<string, Soup>): void {
    const name = `prop_${index}`;
    this.model.add(this.model.node(name, hub), parts, 50);
    this.props.push({ node: name, hub: round(hub), axis: [0, 0, 1] });
  }

  addGear(
    id: 'nose' | 'mainL' | 'mainR',
    pivot: V3,
    retractAxis: V3,
    retractAngleDeg: number,
    parts: Map<string, Soup>,
  ): void {
    const name = id === 'nose' ? 'gear_nose' : id === 'mainL' ? 'gear_main_l' : 'gear_main_r';
    this.model.add(this.model.node(name, pivot), parts, 50);
    this.gear.push({ node: name, id, pivot: round(pivot), retractAxis: round(retractAxis, 5), retractAngleDeg });
  }

  /**
   * Register a fighter control surface (a hinged device, or a whole all-moving surface) driven
   * by mixed commands. Rudders are surfaces too; the first one registered with a yaw gain is
   * also the manifest's `rudder`.
   */
  surface(d: BuiltDevice, minDeg: number, maxDeg: number, gains: SurfaceGains, creaseDeg = 40): void {
    const node = this.model.node(d.node, d.pivot);
    this.model.add(node, d.parts, creaseDeg);
    const entry: ManifestSurface = { node: d.node, pivot: round(d.pivot), axis: round(d.axis, 5), minDeg, maxDeg, gains: { ...gains } };
    this.surfaces.push(entry);
    if (this.rudder === null && gains.yaw !== undefined) {
      this.rudder = { node: entry.node, pivot: entry.pivot, axis: entry.axis, minDeg, maxDeg };
    }
  }

  /**
   * A left-side surface and its mirror image (`_l` -> `_r`). A mirrored hinge turns the
   * mirror-image way for the same angle, so the symmetric commands (pitch, flap, speedbrake,
   * leading-edge flap) keep their gains and the antisymmetric ones (roll, yaw) change sign.
   */
  surfacePair(left: BuiltDevice, minDeg: number, maxDeg: number, gains: SurfaceGains): void {
    if (!left.node.includes('_l')) throw new Error(`left device name must contain _l: ${left.node}`);
    this.surface(left, minDeg, maxDeg, gains);
    const mirrored: SurfaceGains = { ...gains };
    if (gains.roll !== undefined) mirrored.roll = -gains.roll;
    if (gains.yaw !== undefined) mirrored.yaw = -gains.yaw;
    this.surface(mirrorDevice(left, left.node.replace('_l', '_r')), minDeg, maxDeg, mirrored);
  }

  /** Register a nozzle: its petals (each a node hinged on the ring) and the afterburner flame node. */
  addNozzle(
    engine: number,
    petals: { node: string; pivot: V3; axis: V3; parts: Map<string, Soup> }[],
    restOpening: number,
    degPerUnit: number,
    flame: { node: string; origin: V3; parts: Map<string, Soup> },
  ): void {
    for (const p of petals) this.model.add(this.model.node(p.node, p.pivot), p.parts, 50);
    this.model.add(this.model.node(flame.node, flame.origin), flame.parts, 60);
    this.model.excludeFromBounds(flame.node);
    this.nozzles.push({
      engine,
      petals: petals.map((p) => ({ node: p.node, pivot: round(p.pivot), axis: round(p.axis, 5) })),
      restOpening,
      degPerUnit,
      flame: { node: flame.node, origin: round(flame.origin) },
    });
  }

  /** Register the opening part of the canopy (hinged; positive opens). */
  setCanopy(node: string, pivot: V3, axis: V3, maxDeg: number, parts: Map<string, Soup>): void {
    this.model.add(this.model.node(node, pivot), parts, 30);
    this.canopy = { node, pivot: round(pivot), axis: round(axis, 5), minDeg: 0, maxDeg };
  }

  /** Register a gear-bay door that opens as its leg extends. */
  addDoor(door: ManifestDoor, parts: Map<string, Soup>): void {
    this.model.add(this.model.node(door.node, door.pivot), parts, 40);
    this.doors.push({ ...door, pivot: round(door.pivot), axis: round(door.axis, 5) });
  }

  manifest(): AircraftManifestEntry {
    if (!this.rudder) throw new Error(`${this.id}: no rudder`);
    const order = (h: ManifestHinge[]): ManifestHinge[] => [...h].sort((a, b) => a.node.localeCompare(b.node));
    const entry: AircraftManifestEntry = {
      props: this.props,
      gearRetractable: this.data.geometry.gearRetractable,
      gear: this.gear,
      flaps: order(this.hinges.flaps),
      ailerons: order(this.hinges.ailerons),
      elevators: order(this.hinges.elevators),
      rudder: this.rudder,
      spoilers: order(this.hinges.spoilers),
    };
    if (this.surfaces.length > 0 || this.nozzles.length > 0) {
      if (this.canopy === null) throw new Error(`${this.id}: a fighter needs a canopy`);
      entry.fighter = {
        surfaces: [...this.surfaces].sort((a, b) => a.node.localeCompare(b.node)),
        nozzles: this.nozzles,
        canopy: this.canopy,
        gearDoors: this.doors,
      };
    }
    return entry;
  }
}
