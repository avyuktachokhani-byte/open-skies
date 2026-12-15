'use client';

import { Slider, Toggle } from '@/components/ui';
import { updateAudio, useSettingsStore, type AudioSettings as AudioValues } from '@/state/settingsStore';
import styles from './settings.module.css';

const percent = (value: number) => `${Math.round(value * 100)} %`;

const GROUPS: readonly { key: Exclude<keyof AudioValues, 'muted' | 'master'>; label: string; hint: string }[] = [
  { key: 'engine', label: 'Engine', hint: 'Engine, propeller and fan noise.' },
  { key: 'environment', label: 'Wind', hint: 'Wind and the rush of air over the airframe.' },
  { key: 'warnings', label: 'Warnings', hint: 'Stall horn, ground-proximity and other alerts.' },
];

/** Settings > Audio: master and per-group volumes, and mute. Read by the sound engine. */
export function AudioSettings() {
  const audio = useSettingsStore((state) => state.audio);
  return (
    <div className={styles.tabBody}>
      <Toggle
        label="Mute all sound"
        checked={audio.muted}
        testId="settings-audio-muted"
        onChange={(muted) => updateAudio({ muted })}
      />
      <Slider
        label="Master volume"
        value={audio.master}
        step={0.05}
        format={percent}
        disabled={audio.muted}
        testId="settings-audio-master"
        onChange={(master) => updateAudio({ master })}
      />
      {GROUPS.map((group) => (
        <Slider
          key={group.key}
          label={group.label}
          hint={group.hint}
          value={audio[group.key]}
          step={0.05}
          format={percent}
          disabled={audio.muted}
          testId={`settings-audio-${group.key}`}
          onChange={(value) => updateAudio({ [group.key]: value })}
        />
      ))}
    </div>
  );
}
