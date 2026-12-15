'use client';

import { RadioList } from '@/components/ui';
import { UNIT_SYSTEMS } from '@/lib/units';
import { updateSettings, useSettingsStore } from '@/state/settingsStore';
import { UNIT_NAMES, unitExample, unitSummary } from './settingsText';
import styles from './settings.module.css';

const UNIT_OPTIONS = UNIT_SYSTEMS.map((units) => ({
  value: units,
  label: `${UNIT_NAMES[units]} (${unitSummary(units)})`,
  description: `For example ${unitExample(units)}.`,
}));

/** Settings > Units: what the HUD and the menus measure in. The HUD follows at once. */
export function UnitsSettings() {
  const units = useSettingsStore((state) => state.units);
  return (
    <div className={styles.tabBody}>
      <RadioList
        label="Units for speed, altitude and climb"
        options={UNIT_OPTIONS}
        value={units}
        testId="settings-units"
        onChange={(value) => updateSettings({ units: value })}
      />
      <p className={styles.sectionHint}>
        Aviation units are the ones pilots and air traffic control use: knots, feet and feet per minute.
      </p>
    </div>
  );
}
