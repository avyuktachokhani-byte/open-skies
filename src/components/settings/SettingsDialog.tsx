'use client';

import { useState } from 'react';
import { Dialog, Tabs, tabPanelProps, type TabItem } from '@/components/ui';
import { JoystickIcon, MonitorIcon, RulerIcon, SpeakerIcon } from '@/components/ui/icons';
import { closeOverlay, type SettingsTab } from '@/state/uiStore';
import { AudioSettings } from './AudioSettings';
import { ControlsSettings } from './ControlsSettings';
import { GraphicsSettings } from './GraphicsSettings';
import { UnitsSettings } from './UnitsSettings';
import styles from './settings.module.css';

const TABS: readonly TabItem<SettingsTab>[] = [
  { id: 'graphics', label: 'Graphics', icon: <MonitorIcon size={18} /> },
  { id: 'units', label: 'Units', icon: <RulerIcon size={18} /> },
  { id: 'controls', label: 'Controls', icon: <JoystickIcon size={18} /> },
  { id: 'audio', label: 'Audio', icon: <SpeakerIcon size={18} /> },
];

const ID_PREFIX = 'settings';

/**
 * Settings, from the toolbar, the pause menu or the main menu. Every change applies at once
 * and is saved (src/state/settingsStore.ts); closing returns to where it was opened from.
 */
export function SettingsDialog({ tab, active }: { tab: SettingsTab; active: boolean }) {
  const [selected, setSelected] = useState<SettingsTab>(tab);
  return (
    <Dialog title="Settings" size="large" onClose={closeOverlay} active={active} testId="settings-dialog" bodyClassName={styles.body}>
      <Tabs label="Settings sections" tabs={TABS} selected={selected} onSelect={setSelected} idPrefix={ID_PREFIX} />
      <div {...tabPanelProps(ID_PREFIX, selected)} className={styles.panel} data-testid={`settings-panel-${selected}`}>
        {selected === 'graphics' ? <GraphicsSettings /> : null}
        {selected === 'units' ? <UnitsSettings /> : null}
        {selected === 'controls' ? <ControlsSettings /> : null}
        {selected === 'audio' ? <AudioSettings /> : null}
      </div>
    </Dialog>
  );
}
