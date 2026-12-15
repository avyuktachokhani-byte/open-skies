/**
 * What the settings screen says about each choice, derived from the values the engine really
 * uses (src/engine/world/quality.ts, src/lib/units.ts), so the text cannot drift from the
 * behaviour. Pure: unit-tested in tests/unit/ui.
 */
import {
  AUTO_MAX_LEVEL,
  QUALITY_CHOICES,
  TIER_SETTINGS,
  autoBaseTier,
  targetFpsFor,
  type AntiAliasing,
  type QualityChoice,
  type QualityTier,
} from '@/engine/world/quality';
import { formatAltitude, formatSpeed, formatVerticalSpeed, unitLabels, type UnitSystem } from '@/lib/units';
import type { TouchControlsChoice } from '@/state/settingsStore';

export const QUALITY_NAMES: Record<QualityChoice, string> = {
  auto: 'Auto',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  ultra: 'Ultra',
};

const ANTI_ALIASING: Record<AntiAliasing, string> = {
  none: 'no edge smoothing',
  fxaa: 'FXAA edge smoothing',
  msaa2: '2× MSAA edge smoothing',
  msaa4: '4× MSAA edge smoothing',
};

/** Finest imagery level 13 is the satellite source's full 10 m resolution; each level less halves it. */
function imageryResolutionM(level: number): number {
  return 10 * 2 ** Math.max(0, 13 - level);
}

function kilometres(metres: number): string {
  const km = metres / 1000;
  return `${Number.isInteger(km) ? km.toFixed(0) : km.toFixed(1)} km`;
}

/** One sentence about what a fixed tier does. */
export function describeQualityTier(tier: QualityTier): string {
  const s = TIER_SETTINGS[tier];
  const resolution =
    s.resolutionScale < 1
      ? `${Math.round(s.resolutionScale * 100)} % render resolution`
      : `full resolution up to ${s.maxPixelRatio}× pixel density`;
  const shadows = s.shadows ? `${s.softShadows ? 'soft shadows' : 'shadows'} (${s.shadowMapSize} px)` : 'no shadows';
  const parts = [
    resolution,
    shadows,
    s.hdr ? 'HDR lighting' : 'standard lighting',
    ANTI_ALIASING[s.antiAliasing],
    `${imageryResolutionM(s.imageryMaxLevel)} m satellite imagery`,
    `buildings within ${kilometres(s.objectRadiusM)}`,
  ];
  const text = parts.join(', ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** What 'auto' does on this kind of device. */
export function describeAutoQuality(): string {
  const desk = { touch: false };
  const touch = { touch: true };
  return (
    `Starts at ${QUALITY_NAMES[autoBaseTier(desk)]} on computers and ${QUALITY_NAMES[autoBaseTier(touch)]} on phones and tablets, ` +
    `then lowers detail step by step to hold ${targetFpsFor(desk)} fps (${targetFpsFor(touch)} fps on touch devices) before it drops frames.`
  );
}

export function describeQuality(choice: QualityChoice): string {
  return choice === 'auto' ? describeAutoQuality() : describeQualityTier(choice);
}

export const QUALITY_OPTIONS: readonly { value: QualityChoice; label: string; description: string }[] = QUALITY_CHOICES.map(
  (choice) => ({ value: choice, label: QUALITY_NAMES[choice], description: describeQuality(choice) }),
);

/** "Auto, lowered 2 of 9 steps to keep the frame rate." etc. for the quality in effect. */
export function describeQualityInEffect(choice: QualityChoice, autoLevel: number | null): string {
  if (choice !== 'auto') {
    return `${QUALITY_NAMES[choice]}.`;
  }
  if (autoLevel === null || autoLevel === 0) {
    return 'Auto, at full detail for this device.';
  }
  return `Auto, lowered ${autoLevel} of ${AUTO_MAX_LEVEL} steps to keep the frame rate.`;
}

export const UNIT_NAMES: Record<UnitSystem, string> = {
  aviation: 'Aviation',
  metric: 'Metric',
  imperial: 'Imperial',
};

/** "kt · ft · fpm" */
export function unitSummary(units: UnitSystem): string {
  const labels = unitLabels(units);
  return `${labels.speed} · ${labels.altitude} · ${labels.verticalSpeed}`;
}

/** The same sample flight state in each unit system: 120 kt, 3,000 ft, climbing 500 fpm. */
export function unitExample(units: UnitSystem): string {
  const speedMs = 61.733; // 120 kt
  const altitudeM = 914.4; // 3,000 ft
  const climbMs = 2.54; // 500 fpm
  return `${formatSpeed(speedMs, units)}, ${formatAltitude(altitudeM, units)}, ${formatVerticalSpeed(climbMs, units)}`;
}

export const TOUCH_CONTROL_OPTIONS: readonly { value: TouchControlsChoice; label: string; description: string }[] = [
  { value: 'auto', label: 'Auto', description: 'Shown on phones and tablets, hidden on computers.' },
  { value: 'always', label: 'Always', description: 'Always shown, also on computers (for touch-screen laptops).' },
  { value: 'never', label: 'Never', description: 'Never shown, also on phones and tablets (for a tablet with a keyboard).' },
];
