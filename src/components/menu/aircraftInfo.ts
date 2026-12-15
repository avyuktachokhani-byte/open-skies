/**
 * What the aircraft picker says about each type: the real published figures from
 * src/sim/aircraft/data (the same numbers the flight model is tested against), formatted in
 * the player's units, with the sources they come from. Pure: unit-tested in tests/unit/ui.
 *
 * In aviation units the figures are shown in the units they are published in (kt, ft, nm);
 * metric and imperial convert them.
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
import type { AircraftData, AircraftId, SourceRef } from '@/sim/types';

export interface SpecRow {
  /** Stable key (also the test id suffix). */
  id: 'engines' | 'mtow' | 'cruise' | 'stall' | 'ceiling' | 'climb' | 'wingspan' | 'length' | 'range' | 'seats';
  label: string;
  value: string;
}

export interface AircraftInfo {
  id: AircraftId;
  name: string;
  manufacturer: string;
  short: string;
  /** "Single-engine piston", "Wide-body airliner"... */
  category: string;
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
};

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
  return count;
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
    range:
      published.rangeNm === undefined
        ? null
        : { id: 'range', label: 'Range', value: formatDistance(nauticalMilesToMetres(published.rangeNm), units) },
    seats: published.seats === undefined ? null : { id: 'seats', label: 'Seats', value: published.seats },
  };
  const specs = Object.values(rows).filter((row): row is SpecRow => row !== null);
  const cruiseShort =
    published.cruiseMach !== undefined ? `Mach ${published.cruiseMach.toFixed(2)}` : speed(published.cruiseKtas);

  return {
    id,
    name: data.name,
    manufacturer: data.manufacturer,
    short: data.short,
    category: CATEGORY[data.category],
    thumbnail: `/thumbs/aircraft/${id}.png`,
    headline: [
      { id: 'cruise', label: 'Cruise', value: cruiseShort },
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
        value: `${published.engine.count} × ${published.engine.kind === 'piston' ? 'piston' : 'turbofan'}`,
      },
    ],
    specs,
    sources: published.sources,
  };
}
