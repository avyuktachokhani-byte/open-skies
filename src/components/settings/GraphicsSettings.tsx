'use client';

import { RadioList, Toggle, useKeyboardHints } from '@/components/ui';
import { updateSettings, useSettingsStore } from '@/state/settingsStore';
import { useWorldStore } from '@/state/worldStore';
import { useKeyLabel } from './useKeyLabel';
import { QUALITY_OPTIONS, describeQualityInEffect } from './settingsText';
import styles from './settings.module.css';

/** Settings > Graphics: the quality tier (or automatic) and the debug readout. */
export function GraphicsSettings() {
  const choice = useSettingsStore((state) => state.graphicsQuality);
  const showDebug = useSettingsStore((state) => state.showDebug);
  const inEffect = useWorldStore((state) => state.quality);
  const keyLabel = useKeyLabel('debug', true);
  const debugKey = useKeyboardHints() ? keyLabel : undefined;

  return (
    <div className={styles.tabBody}>
      <RadioList
        label="Graphics quality"
        options={QUALITY_OPTIONS}
        value={choice}
        testId="settings-quality"
        onChange={(graphicsQuality) => updateSettings({ graphicsQuality })}
      />
      <p className={styles.sectionHint} data-testid="settings-quality-now">
        In effect now: {describeQualityInEffect(inEffect.choice, inEffect.autoLevel)}
      </p>
      <Toggle
        label="Debug readout"
        description={`Frame rate, quality step, position and simulated time in the top left corner${debugKey !== undefined ? ` (key: ${debugKey})` : ''}.`}
        checked={showDebug}
        testId="settings-debug"
        onChange={(value) => updateSettings({ showDebug: value })}
      />
    </div>
  );
}
