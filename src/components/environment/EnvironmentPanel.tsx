'use client';

import { useEffect, useId, type KeyboardEvent } from 'react';
import { useEngine } from '@/components/shell/EngineContext';
import { IconButton, Panel, Segmented, Slider, Toggle, type SegmentOption } from '@/components/ui';
import { CloseIcon } from '@/components/ui/icons';
import { formatClock } from '@/engine/world/sky/localTime';
import type { ZoneKind } from '@/engine/world/sky/timeZone';
import { WEATHER_PRESETS, WEATHER_PRESET_IDS, type WeatherPresetId } from '@/engine/world/weather/presets';
import { formatDistance, formatHeading, formatSpeed } from '@/lib/units';
import { environmentStore, useEnvironmentStore } from '@/state/environmentStore';
import { flightStore } from '@/state/flightStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import styles from './environment.module.css';

const PRESET_SHORT_LABELS: Record<WeatherPresetId, string> = {
  clear: 'Clear',
  scattered: 'Scattered',
  overcast: 'Overcast',
  haze: 'Haze',
};

const PRESET_OPTIONS: readonly SegmentOption<WeatherPresetId>[] = WEATHER_PRESET_IDS.map((id) => ({
  value: id,
  label: PRESET_SHORT_LABELS[id],
}));

/** What the local time is, by how it is told (src/engine/world/sky/timeZone.ts). */
const TIME_NOTES: Record<ZoneKind, string> = {
  civil:
    'Local time is the clock time of the time zone below the aircraft, daylight saving time included, and follows you from zone to zone. The sun is placed exactly for that date and time.',
  nautical:
    'Over the open sea local time is nautical time, as ships keep it: one hour for every 15° of longitude. The sun is placed exactly for that date and time.',
  solar:
    'This browser does not know the time zone here, so local time is solar time: noon is when the sun is highest at the aircraft\'s longitude. Clocks there may read differently.',
};

/** Five-minute steps on the time-of-day slider. */
const TIME_STEP_MIN = 5;

export function closeEnvironmentPanel(): void {
  environmentStore.setState({ panelOpen: false });
}

function sunText(elevationDeg: number): string {
  const rounded = Math.round(elevationDeg);
  if (rounded > 0) {
    return `${rounded}° above the horizon`;
  }
  if (rounded < 0) {
    return `${-rounded}° below the horizon`;
  }
  return 'on the horizon';
}

function sunTimes(sunrise: number | null, sunset: number | null, elevationDeg: number): string {
  if (sunrise === null || sunset === null) {
    return elevationDeg > 0 ? 'The sun does not set today' : 'The sun does not rise today';
  }
  return `Sunrise ${formatClock(sunrise)} · sunset ${formatClock(sunset)}`;
}

/**
 * Time & weather (toolbar button, order 40): date, time of day, "Real local time", weather
 * preset, and the wind and visibility where the aircraft is. Non-modal: the flight goes on
 * while it is open. Closes with Escape, its close button, the toolbar button, or when a menu,
 * the map or the teleport dialog opens.
 */
export function EnvironmentPanel() {
  const engine = useEngine();
  const open = useEnvironmentStore((state) => state.panelOpen);
  const started = useUiStore((state) => state.started);
  const overlayOpen = useUiStore((state) => state.overlays.length > 0);

  useEffect(() => {
    if (overlayOpen && open) {
      closeEnvironmentPanel();
    }
  }, [overlayOpen, open]);

  useEffect(
    () =>
      flightStore.subscribe((state, previous) => {
        if ((state.mapOpen && !previous.mapOpen) || (state.teleportOpen && !previous.teleportOpen)) {
          closeEnvironmentPanel();
        }
      }),
    [],
  );

  if (!open || engine === null || !started || overlayOpen) {
    return null;
  }
  return <PanelBody />;
}

function PanelBody() {
  const engine = useEngine();
  const titleId = useId();
  const dateId = useId();
  const units = useSettingsStore((state) => state.units);
  const realTime = useEnvironmentStore((state) => state.realTime);
  const localDate = useEnvironmentStore((state) => state.localDate);
  const localMinutes = useEnvironmentStore((state) => state.localMinutes);
  const timeZoneKind = useEnvironmentStore((state) => state.timeZoneKind);
  const timeBasisLabel = useEnvironmentStore((state) => state.timeBasisLabel);
  const sunElevationDeg = useEnvironmentStore((state) => state.sunElevationDeg);
  const sunriseMinutes = useEnvironmentStore((state) => state.sunriseMinutes);
  const sunsetMinutes = useEnvironmentStore((state) => state.sunsetMinutes);
  const weather = useEnvironmentStore((state) => state.weather);
  const windFromDeg = useEnvironmentStore((state) => state.windFromDeg);
  const windSpeedMs = useEnvironmentStore((state) => state.windSpeedMs);
  const visibilityM = useEnvironmentStore((state) => state.visibilityM);
  const inCloud = useEnvironmentStore((state) => state.inCloud);

  if (engine === null) {
    return null;
  }

  const setTime = (minutes: number) => engine.sky.setLocalTime(localDate, minutes);
  const setDate = (date: string) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      engine.sky.setLocalTime(date, localMinutes);
    }
  };
  const setWeather = (id: WeatherPresetId) => {
    engine.weather.setPreset(id);
    environmentStore.setState({ weather: id });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      // Close the panel rather than open the pause menu.
      event.stopPropagation();
      closeEnvironmentPanel();
    }
  };

  const calm = windSpeedMs < 0.5;
  return (
    <Panel
      className={styles.panel}
      role="region"
      aria-labelledby={titleId}
      data-testid="environment-panel"
      onKeyDown={onKeyDown}
    >
      <div className={styles.header}>
        <h2 id={titleId} className={styles.title}>
          Time &amp; weather
        </h2>
        <IconButton label="Close time and weather" icon={<CloseIcon />} plain onClick={closeEnvironmentPanel} />
      </div>

      <section className={styles.section} aria-label="Time">
        <h3 className={styles.sectionTitle}>Time</h3>
        <Toggle
          label="Real local time"
          description="The real date and time where you are flying, kept up to date."
          checked={realTime}
          onChange={(on) => engine.sky.setRealTime(on)}
          testId="environment-real-time"
        />
        <div className={styles.dateRow}>
          <label htmlFor={dateId} className={styles.dateLabel}>
            Date
          </label>
          <input
            id={dateId}
            type="date"
            className={styles.dateInput}
            value={localDate}
            min="1900-01-01"
            max="2199-12-31"
            required
            data-testid="environment-date"
            onChange={(event) => setDate(event.target.value)}
          />
        </div>
        <Slider
          label="Time of day"
          value={Math.round(localMinutes / TIME_STEP_MIN) * TIME_STEP_MIN}
          min={0}
          max={1440 - TIME_STEP_MIN}
          step={TIME_STEP_MIN}
          format={formatClock}
          onChange={setTime}
          testId="environment-time"
        />
        <dl className={styles.facts}>
          <dt>Clock</dt>
          <dd data-testid="environment-time-basis">
            {formatClock(localMinutes)} {timeZoneKind === 'solar' ? '' : 'local '}({timeBasisLabel})
          </dd>
          <dt>Sun</dt>
          <dd>{sunText(sunElevationDeg)}</dd>
          <dt>Day</dt>
          <dd>{sunTimes(sunriseMinutes, sunsetMinutes, sunElevationDeg)}</dd>
        </dl>
        <p className={styles.note} data-testid="environment-time-note">
          {TIME_NOTES[timeZoneKind]}
        </p>
      </section>

      <section className={styles.section} aria-label="Weather">
        <h3 className={styles.sectionTitle}>Weather</h3>
        <Segmented
          label="Conditions"
          options={PRESET_OPTIONS}
          value={weather}
          onChange={setWeather}
          hint={WEATHER_PRESETS[weather].description}
          columns={2}
          testId="environment-weather"
        />
        <dl className={styles.facts} data-testid="environment-conditions">
          <dt>Wind</dt>
          <dd>{calm ? 'Calm' : `${formatHeading(windFromDeg)}° at ${formatSpeed(windSpeedMs, units)}`}</dd>
          <dt>Visibility</dt>
          <dd>
            {formatDistance(visibilityM, units)}
            {inCloud ? <span className={styles.inCloud}> · in cloud</span> : null}
          </dd>
        </dl>
      </section>
    </Panel>
  );
}
