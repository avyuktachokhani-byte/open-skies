/**
 * Shared scaffolding for the five aircraft builders: a `Model` plus the bookkeeping that
 * becomes `src/data/modelManifest.ts` (animatable nodes, pivots, hinge axes, ranges).
 */

import { AIRCRAFT_DATA, AIRCRAFT_DIMENSIONS } from '../../../src/sim/aircraft/data';
import type { AircraftData, AircraftId } from '../../../src/sim/types';
import type { AircraftDimensions } from '../../../src/sim/aircraft/data/stance';
import { AIRCRAFT_PALETTE } from '../lib/materials';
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

export interface AircraftManifestEntry {
  props: ManifestProp[];
  gearRetractable: boolean;
  gear: ManifestGearLeg[];
  flaps: ManifestHinge[];
  ailerons: ManifestHinge[];
  elevators: ManifestHinge[];
  rudder: ManifestHinge;
  spoilers: ManifestHinge[];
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

  constructor(readonly id: AircraftId) {
    this.model = new Model(id, AIRCRAFT_PALETTE);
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

  manifest(): AircraftManifestEntry {
    if (!this.rudder) throw new Error(`${this.id}: no rudder`);
    const order = (h: ManifestHinge[]): ManifestHinge[] => [...h].sort((a, b) => a.node.localeCompare(b.node));
    return {
      props: this.props,
      gearRetractable: this.data.geometry.gearRetractable,
      gear: this.gear,
      flaps: order(this.hinges.flaps),
      ailerons: order(this.hinges.ailerons),
      elevators: order(this.hinges.elevators),
      rudder: this.rudder,
      spoilers: order(this.hinges.spoilers),
    };
  }
}
