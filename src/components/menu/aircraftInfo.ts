/**
 * What the aircraft picker says about each type: the real published figures from
 * src/sim/aircraft/data (the same numbers the flight model is tested against), formatted in
 * the player's units, with the sources they come from. Pure: unit-tested in tests/unit/ui.
 *
 * In aviation units the figures are shown in the units they are published in (kt, ft, nm);
 * metric and imperial convert them.
 *
 * Fighters: the rows keep their ids, with fighter wording. The speed row gives the published
 * maximum Mach (no fighter publishes a cruise speed), the engine row the dry (MIL) and wet
 * (full afterburner) thrust, and the g and angle-of-attack limits follow the dimensions. A field
 * the sources do not publish (`published.fighter.notPublished`) is never shown as a published
 * figure: it reads "not published", or carries "derived" / "estimate" after the number.
 */
import {
  feetToMetres,
  formatAltitude,
  formatDistance,
  formatMass,
  formatNumber,
  formatSpeed,
  knotsToMs,
  metresToFeet,
  nauticalMilesToMetres,
  fpmToMs,
  formatVerticalSpeed,
  type UnitSystem,
} from '@/lib/units';
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import type { AircraftData, AircraftId, FighterPublished, FighterUnpublishedField, SourceRef } from '@/sim/types';

export interface SpecRow {
  /** Stable key (also the test id suffix). */
  id: 'engines' | 'mtow' | 'cruise' | 'stall' | 'ceiling' | 'climb' | 'wingspan' | 'length' | 'gLimit' | 'aoaLimit' | 'range' | 'seats';
  label: string;
  value: string;
}

export interface AircraftInfo {
  id: AircraftId;
  name: string;
  manufacturer: string;
  short: string;
  /** "Single-engine piston", "Wide-body airliner", "Twin-engine fighter"... */
  category: string;
  /** Picker group. */
  group: 'civil' | 'fighter';
  /** Picture of OUR 3D model (public/thumbs/aircraft/<id>.png, rendered by scripts/build-models/preview.ts). */
  thumbnail: string;
  /** The three figures shown on the compact card. */
  headline: SpecRow[];
  /** Every figure, in a fixed order; range and seats only where the data has them. */
  specs: SpecRow[];
  sources: SourceRef[];
}

const CATEGORY: Record<AircraftData['category'], string> = {
  'single-piston': 'Single-engine piston',
  'twin-piston': 'Twin-engine piston',
  'narrowbody-jet': 'Narrow-body airliner',
  'widebody-jet': 'Wide-body airliner',
  fighter: 'Fighter',
};

function category(data: AircraftData): string {
  if (data.category === 'fighter') {
    return `${data.published.engine.count === 1 ? 'Single' : 'Twin'}-engine fighter`;
  }
  return CATEGORY[data.category];
}

/** kW to mechanical horsepower. */
const KW_PER_HP = 0.745699872;

function engines(data: AircraftData): string {
  const { engine } = data.published;
  const count = `${engine.count} × ${engine.model}`;
  if (engine.kind === 'piston' && engine.powerKw !== undefined) {
    return `${count}, ${formatNumber(engine.powerKw)} kW (${formatNumber(engine.powerKw / KW_PER_HP)} hp) each`;
  }
  if (engine.kind === 'turbofan' && engine.thrustKn !== undefined) {
    return `${count}, ${formatNumber(engine.thrustKn, 1)} kN thrust each`;
  }
  if (engine.kind === 'afterburning-turbofan' && engine.thrustKn !== undefined && engine.dryThrustKn !== undefined) {
    return `${count}, ${formatNumber(engine.dryThrustKn, 1)} kN dry, ${formatNumber(engine.thrustKn, 1)} kN with afterburner each`;
  }
  return count;
}

/** How a fighter's unpublished field is labelled, or null when the figure is published. */
function noteOf(fighter: FighterPublished, field: FighterUnpublishedField): 'derived' | 'estimate' | 'design point' | 'not published' | null {
  const note = fighter.notPublished.find((n) => n.field === field);
  if (note === undefined) return null;
  return note.kind === 'unpublished' ? 'not published' : note.kind === 'design-point' ? 'design point' : note.kind;
}

/** A fighter figure with its status: the value, "value (derived)", or "not published". */
function fighterFigure(fighter: FighterPublished, field: FighterUnpublishedField, value: number, show: (v: number) => string): string {
  const note = noteOf(fighter, field);
  if (note === 'not published' || !Number.isFinite(value)) return 'not published';
  return note === null ? show(value) : `${show(value)} (${note})`;
}

/** Marks a figure whose only source is C grade (see FighterPublished.unverified). */
function unverified(fighter: FighterPublished, field: 'climbRateFpm' | 'maxSeaLevelKtas', text: string): string {
  return fighter.unverified?.includes(field) === true ? `${text} (unverified)` : text;
}

function maxSpeed(fighter: FighterPublished, units: UnitSystem): string {
  const at = fighter.maxMachAltFt === null ? '' : ` at ${formatAltitude(feetToMetres(fighter.maxMachAltFt), units)}`;
  const sea =
    fighter.maxSeaLevelKtas === undefined
      ? ''
      : `; ${unverified(fighter, 'maxSeaLevelKtas', `${formatSpeed(knotsToMs(fighter.maxSeaLevelKtas), units)} true airspeed at sea level`)}`;
  return `Mach ${fighter.maxMach.toFixed(2)}${at}${sea}`;
}

function gLimit(fighter: FighterPublished, units: UnitSystem): string {
  const neg = fighter.gLimitNeg === null ? '' : ` / ${formatNumber(fighter.gLimitNeg, 1).replace('-', '\u2212')} g`;
  const base = `+${formatNumber(fighter.gLimitPos, 1)} g${neg}`;
  if (fighter.gSchedule !== undefined) {
    return `${base} up to ${formatMass(fighter.gSchedule.fullLimitUpToKg, units === 'imperial' ? 'imperial' : 'metric')}, +${formatNumber(fighter.gSchedule.limitAtMtowG, 1)} g at maximum take-off mass`;
  }
  return base;
}

function aoaLimit(fighter: FighterPublished): string {
  if (fighter.aoaLimitDeg === null) {
    return fighter.maxStickAoaDeg === undefined ? 'No limiter' : `No limiter (about ${formatNumber(fighter.maxStickAoaDeg)}° with full aft stick)`;
  }
  const range = fighter.aoaLimitRangeDeg === undefined ? '' : ` (sources give ${fighter.aoaLimitRangeDeg[0]}–${fighter.aoaLimitRangeDeg[1]}°)`;
  return `${formatNumber(fighter.aoaLimitDeg)}°, flight-control limiter${range}`;
}

/** "8,500 ft" in aviation and imperial, metres in metric; flight levels for jets in aviation units. */
function cruiseAltitude(data: AircraftData, units: UnitSystem): string {
  const feet = data.published.cruiseAltFt;
  if (units === 'aviation' && feet >= 18_000) {
    return `FL${Math.round(feet / 100)}`;
  }
  return formatAltitude(feetToMetres(feet), units);
}

function cruise(data: AircraftData, units: UnitSystem): string {
  const { published } = data;
  const tas = `${formatSpeed(knotsToMs(published.cruiseKtas), units)} true airspeed`;
  const at = cruiseAltitude(data, units);
  if (published.cruiseMach !== undefined) {
    return `Mach ${published.cruiseMach.toFixed(2)} (${tas}) at ${at}`;
  }
  return `${tas} at ${at}`;
}

function ceiling(data: AircraftData, units: UnitSystem): string {
  const feet = data.published.serviceCeilingFt;
  return formatAltitude(feetToMetres(feet), units);
}

/** Lengths: metres (and feet in brackets outside metric). */
function length(metres: number, units: UnitSystem): string {
  const m = `${formatNumber(metres, 2)} m`;
  return units === 'metric' ? m : `${m} (${formatNumber(metresToFeet(metres), 1)} ft)`;
}

function mass(kg: number, units: UnitSystem): string {
  // Masses are published in kg (airliners) or lb (light aircraft, converted in the data file).
  return units === 'imperial' ? formatMass(kg, 'imperial') : `${formatMass(kg, 'metric')} (${formatMass(kg, 'imperial')})`;
}

export function aircraftInfo(id: AircraftId, units: UnitSystem): AircraftInfo {
  const data = AIRCRAFT_DATA[id];
  const { published } = data;
  const speed = (kt: number) => formatSpeed(knotsToMs(kt), units);

  const rows: Record<SpecRow['id'], SpecRow | null> = {
    engines: { id: 'engines', label: 'Engines', value: engines(data) },
    mtow: { id: 'mtow', label: 'Max take-off mass', value: mass(published.mtowKg, units) },
    cruise: { id: 'cruise', label: 'Cruise', value: cruise(data, units) },
    stall: {
      id: 'stall',
      label: 'Stall speed',
      value: `${speed(published.stallCleanKt)} clean, ${speed(published.stallLandingKt)} landing flaps (calibrated)`,
    },
    ceiling: { id: 'ceiling', label: 'Service ceiling', value: ceiling(data, units) },
    climb: {
      id: 'climb',
      label: 'Rate of climb',
      value: formatVerticalSpeed(fpmToMs(published.climbRateFpm), units).replace(/^\+/, ''),
    },
    wingspan: { id: 'wingspan', label: 'Wingspan', value: length(published.wingSpanM, units) },
    length: { id: 'length', label: 'Length', value: length(published.lengthM, units) },
    gLimit: null,
    aoaLimit: null,
    range:
      published.rangeNm === undefined
        ? null
        : { id: 'range', label: 'Range', value: formatDistance(nauticalMilesToMetres(published.rangeNm), units) },
    seats: published.seats === undefined ? null : { id: 'seats', label: 'Seats', value: published.seats },
  };
  const fighter = published.fighter;
  if (fighter !== undefined) {
    rows.cruise = { id: 'cruise', label: 'Maximum speed', value: maxSpeed(fighter, units) };
    const stallClean = fighterFigure(fighter, 'stallCleanKt', published.stallCleanKt, speed);
    const stallLanding = fighterFigure(fighter, 'stallLandingKt', published.stallLandingKt, speed);
    rows.stall = { id: 'stall', label: 'Stall speed', value: `${stallClean} clean, ${stallLanding} landing configuration` };
    rows.climb = {
      id: 'climb',
      label: 'Rate of climb',
      value: fighterFigure(fighter, 'climbRateFpm', published.climbRateFpm, (v) =>
        unverified(fighter, 'climbRateFpm', formatVerticalSpeed(fpmToMs(v), units).replace(/^\+/, '')),
      ),
    };
    rows.gLimit = { id: 'gLimit', label: 'Load limit', value: gLimit(fighter, units) };
    rows.aoaLimit = { id: 'aoaLimit', label: 'Angle-of-attack limit', value: aoaLimit(fighter) };
  }
  const specs = Object.values(rows).filter((row): row is SpecRow => row !== null);
  const cruiseShort =
    fighter !== undefined
      ? `Mach ${fighter.maxMach.toFixed(2)}`
      : published.cruiseMach !== undefined
        ? `Mach ${published.cruiseMach.toFixed(2)}`
        : speed(published.cruiseKtas);
  const engineShort =
    published.engine.kind === 'piston' ? 'piston' : published.engine.kind === 'turbofan' ? 'turbofan' : 'afterburning turbofan';

  return {
    id,
    name: data.name,
    manufacturer: data.manufacturer,
    short: data.short,
    category: category(data),
    group: data.category === 'fighter' ? 'fighter' : 'civil',
    thumbnail: `/thumbs/aircraft/${id}.png`,
    headline: [
      { id: 'cruise', label: fighter !== undefined ? 'Top speed' : 'Cruise', value: cruiseShort },
      {
        id: 'wingspan',
        label: 'Span',
        value:
          units === 'imperial'
            ? `${formatNumber(metresToFeet(published.wingSpanM), 0)} ft`
            : `${formatNumber(published.wingSpanM, 1)} m`,
      },
      {
        id: 'engines',
        label: 'Engines',
        value: `${published.engine.count} × ${engineShort}`,
      },
    ],
    specs,
    sources: published.sources,
  };
}
