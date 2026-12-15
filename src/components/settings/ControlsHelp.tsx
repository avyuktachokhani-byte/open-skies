'use client';

import { Button, Dialog, Kbd, useKeyboardHints } from '@/components/ui';
import { KeyboardIcon } from '@/components/ui/icons';
import { TOUCH_CONTROLS_HELP } from '@/components/touch/help';
import { ACTION_LABELS, describeKey, resolveBindings } from '@/engine/input/bindings';
import { GAMEPAD_LAYOUT } from '@/engine/input/gamepadMapping';
import { useSettingsStore } from '@/state/settingsStore';
import { closeOverlay, openOverlay } from '@/state/uiStore';
import { ACTION_GROUPS } from './keyBindingEdit';
import styles from './settings.module.css';

/** Mouse and touch gestures on the 3D view (src/engine/render/CameraRig.ts). */
const POINTER_HELP: readonly { gesture: string; action: string }[] = [
  { gesture: 'Drag', action: 'Orbit the camera (outside view) or look around (cockpit view)' },
  { gesture: 'Mouse wheel or pinch', action: 'Zoom' },
  { gesture: 'Double click or double tap', action: 'Back behind the aircraft / look ahead again' },
];

/**
 * Every key with the key it is bound to NOW (follows rebinding), the pointer gestures, the
 * on-screen controls and the game-controller layout. Reached from the pause menu.
 */
export function ControlsHelp({ active }: { active: boolean }) {
  const overrides = useSettingsStore((state) => state.keyBindings);
  const invertPitch = useSettingsStore((state) => state.invertPitch);
  const bindings = resolveBindings(overrides);
  const keyHints = useKeyboardHints();
  // A touch-only device (a phone, a tablet without a trackpad) is flown with the on-screen
  // controls: those come first there, the keys after them.
  const touchSections = (
    <>
      <section aria-label="Mouse and touch">
        <h3 className={styles.groupTitle}>Mouse and touch</h3>
        <dl className={styles.helpList}>
          {POINTER_HELP.map((row) => (
            <div key={row.gesture} className={styles.helpRow}>
              <dt>{row.action}</dt>
              <dd className={styles.helpGesture}>{row.gesture}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-label="On-screen controls" data-testid="help-touch">
        <h3 className={styles.groupTitle}>On-screen controls</h3>
        <dl className={styles.helpList}>
          {TOUCH_CONTROLS_HELP.map((row) => (
            <div key={row.control} className={styles.helpRow}>
              <dt>{row.action}</dt>
              <dd className={styles.helpGesture}>{row.control}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-label="Game controller" data-testid="help-gamepad">
        <h3 className={styles.groupTitle}>Game controller</h3>
        <dl className={styles.helpList}>
          {GAMEPAD_LAYOUT.map((row) => (
            <div key={row.control} className={styles.helpRow}>
              <dt>{row.action}</dt>
              <dd className={styles.helpGesture}>{row.control}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );

  return (
    <Dialog
      title="Controls"
      onClose={closeOverlay}
      active={active}
      testId="controls-help"
      footer={
        <Button
          icon={<KeyboardIcon />}
          data-testid="controls-help-change"
          onClick={() => openOverlay({ kind: 'settings', tab: 'controls' })}
        >
          Change keys
        </Button>
      }
    >
      <div className={styles.help}>
        {keyHints ? null : touchSections}
        {keyHints ? null : (
          <p className={styles.sectionHint} data-testid="help-keyboard-note">
            With a keyboard connected:
          </p>
        )}
        {ACTION_GROUPS.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h3 className={styles.groupTitle}>{group.title}</h3>
            <dl className={styles.helpList}>
              {group.actions.map((action) => {
                const keys = bindings[action];
                return (
                  <div key={action} className={styles.helpRow} data-testid={`help-${action}`}>
                    <dt>{ACTION_LABELS[action]}</dt>
                    <dd className={styles.helpKeys}>
                      {keys.length === 0 ? (
                        <span className={styles.noKey}>No key</span>
                      ) : (
                        keys.map((code) => <Kbd key={code}>{describeKey(code)}</Kbd>)
                      )}
                    </dd>
                  </div>
                );
              })}
              {group.actions.includes('pause') ? (
                <div className={styles.helpRow} data-testid="help-escape">
                  <dt>Pause menu, close a menu</dt>
                  <dd className={styles.helpKeys}>
                    <Kbd>Esc</Kbd>
                  </dd>
                </div>
              ) : null}
            </dl>
            {group.title === 'Flying' && invertPitch ? (
              <p className={styles.sectionHint} data-testid="help-inverted">
                Pitch is inverted for the keys and the sticks (Settings, Controls).
              </p>
            ) : null}
          </section>
        ))}
        {keyHints ? touchSections : null}
      </div>
    </Dialog>
  );
}
