'use client';

import { Segmented, Toggle } from '@/components/ui';
import { HANDLING_OPTIONS, handlingOption } from '@/components/menu/handling';
import { GamepadSettings } from '@/components/touch/GamepadSettings';
import { updateSettings, useSettingsStore } from '@/state/settingsStore';
import { KeyBindingsEditor } from './KeyBindingsEditor';
import { TOUCH_CONTROL_OPTIONS } from './settingsText';
import { useKeyLabel } from './useKeyLabel';
import styles from './settings.module.css';

/** Settings > Controls: handling, pitch direction, on-screen controls, game controllers and the keys. */
export function ControlsSettings() {
  const handlingMode = useSettingsStore((state) => state.handlingMode);
  const invertPitch = useSettingsStore((state) => state.invertPitch);
  const touchControls = useSettingsStore((state) => state.touchControls);
  const down = useKeyLabel('pitchDown') ?? 'the nose-down key';
  const up = useKeyLabel('pitchUp') ?? 'the nose-up key';
  const touchOption = TOUCH_CONTROL_OPTIONS.find((option) => option.value === touchControls) ?? TOUCH_CONTROL_OPTIONS[0];

  return (
    <div className={styles.tabBody}>
      <Segmented
        label="Handling"
        options={HANDLING_OPTIONS}
        value={handlingMode}
        testId="settings-handling"
        hint={handlingOption(handlingMode).explanation}
        onChange={(value) => updateSettings({ handlingMode: value })}
      />
      <Toggle
        label="Invert pitch"
        description={
          invertPitch
            ? `On: ${down} pulls the nose up and ${up} pushes it down; a controller stick or the on-screen stick pushed forward (up) raises the nose.`
            : `Off: ${down} pushes the nose down and ${up} pulls it up, like pushing and pulling a control column; so do a controller stick and the on-screen stick.`
        }
        checked={invertPitch}
        testId="settings-invert-pitch"
        onChange={(value) => updateSettings({ invertPitch: value })}
      />
      <Segmented
        label="On-screen flight controls"
        options={TOUCH_CONTROL_OPTIONS.map(({ value, label }) => ({ value, label }))}
        value={touchControls}
        testId="settings-touch-controls"
        hint={touchOption.description}
        onChange={(value) => updateSettings({ touchControls: value })}
      />
      <GamepadSettings />
      <KeyBindingsEditor />
    </div>
  );
}
