'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { CloseIcon, ResetIcon, WarningIcon } from '@/components/ui/icons';
import { ACTION_LABELS, describeKey, resolveBindings, type InputAction } from '@/engine/input/bindings';
import { updateSettings, useSettingsStore } from '@/state/settingsStore';
import {
  ACTION_GROUPS,
  MAX_KEYS_PER_ACTION,
  anyCustomised,
  assignKey,
  checkKey,
  describeConflicts,
  isCustomised,
  removeKey,
  resetAction,
  resetAll,
  unboundActions,
} from './keyBindingEdit';
import styles from './settings.module.css';

/**
 * Where a rebinding stands:
 *  listening  waiting for the player to press a key for `action` (slot `slot`; a slot past the
 *             last key adds one); `message` explains why the last key was refused
 *  confirm    the pressed key is used by other actions: take it from them, or not
 */
type Capture =
  | { phase: 'listening'; action: InputAction; slot: number; message: string | null }
  | { phase: 'confirm'; action: InputAction; slot: number; code: string; message: string };

/** Marks the buttons inside the capture panel: Enter / Space on them press the button instead of being bound. */
const CAPTURE_CONTROL = 'data-capture-control';

/**
 * Press-to-bind key editor (Settings > Controls) over src/engine/input/bindings.ts. Changes are
 * saved at once and reach the engine through the settings store. While it listens for a key,
 * that key goes nowhere else (no flight control, no dialog shortcut); Escape cancels.
 */
export function KeyBindingsEditor() {
  const overrides = useSettingsStore((state) => state.keyBindings);
  const bindings = resolveBindings(overrides);
  const [capture, setCapture] = useState<Capture | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** Focus goes back to this key chip after a capture ends. */
  const returnFocusRef = useRef<string | null>(null);

  const conflicts = describeConflicts(bindings);
  const unbound = unboundActions(bindings);

  const finish = (message: string | null) => {
    setCapture(null);
    setNotice(message);
  };

  const commit = (action: InputAction, slot: number, code: string) => {
    const check = checkKey(overrides, action, code);
    const next = assignKey(overrides, action, slot, code);
    updateSettings({ keyBindings: next });
    const key = describeKey(code);
    let message = `${ACTION_LABELS[action]}: ${key}.`;
    if (check.kind === 'conflict') {
      const left = check.others.filter((other) => resolveBindings(next)[other].length === 0);
      message = `${key} now does ${ACTION_LABELS[action]} instead of ${check.others.map((other) => ACTION_LABELS[other]).join(' and ')}.`;
      if (left.length > 0) {
        message += ` ${left.map((other) => ACTION_LABELS[other]).join(' and ')} ${left.length === 1 ? 'has' : 'have'} no key now.`;
      }
    }
    returnFocusRef.current = `binding-${action}-key-${Math.min(slot, resolveBindings(next)[action].length - 1)}`;
    finish(message);
  };

  // While a capture is open, every key press is ours (capture phase, before the dialog and the
  // window listeners see it). Escape cancels; Tab still moves the focus.
  useEffect(() => {
    if (capture === null) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) {
        return;
      }
      if (event.key === 'Escape' || event.code === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        returnFocusRef.current = `binding-${capture.action}-key-${capture.slot}`;
        finish('Cancelled: no key changed.');
        return;
      }
      if (event.key === 'Tab') {
        return;
      }
      const onControl = event.target instanceof Element && event.target.closest(`[${CAPTURE_CONTROL}]`) !== null;
      if (onControl && (event.key === 'Enter' || event.key === ' ')) {
        return;
      }
      if (capture.phase !== 'listening') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) {
        return;
      }
      const check = checkKey(overrides, capture.action, event.code);
      switch (check.kind) {
        case 'refused':
          setCapture({ ...capture, message: check.message });
          break;
        case 'unchanged':
          returnFocusRef.current = `binding-${capture.action}-key-${capture.slot}`;
          finish(`${describeKey(event.code)} already does ${ACTION_LABELS[capture.action]}.`);
          break;
        case 'conflict':
          setCapture({ phase: 'confirm', action: capture.action, slot: capture.slot, code: event.code, message: check.message });
          break;
        case 'free':
          commit(capture.action, capture.slot, event.code);
          break;
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (capture.phase === 'listening' && event.key !== 'Tab') {
        event.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
    };
  });

  // Put the focus back on the key that was being changed.
  useEffect(() => {
    if (capture !== null || returnFocusRef.current === null) {
      return;
    }
    const testId = returnFocusRef.current;
    returnFocusRef.current = null;
    const target =
      rootRef.current?.querySelector<HTMLElement>(`[data-testid="${testId}"]`) ??
      rootRef.current?.querySelector<HTMLElement>(`[data-testid="${testId.replace(/-key-\d+$/, '-add')}"]`);
    target?.focus();
  }, [capture]);

  const start = (action: InputAction, slot: number) => {
    setNotice(null);
    setCapture({ phase: 'listening', action, slot, message: null });
  };

  return (
    <div ref={rootRef} className={styles.bindings} data-testid="key-bindings">
      <div className={styles.bindingsHead}>
        <div>
          <h3 className={styles.sectionTitle}>Keys</h3>
          <p className={styles.sectionHint}>Choose a key, then press the new key. Esc cancels.</p>
        </div>
        <Button
          icon={<ResetIcon />}
          disabled={!anyCustomised(overrides)}
          data-testid="bindings-reset-all"
          onClick={() => {
            updateSettings({ keyBindings: resetAll() });
            finish('Every key is back to its default.');
          }}
        >
          Reset all keys
        </Button>
      </div>

      <p className={styles.notice} role="status" aria-live="polite" data-testid="bindings-notice">
        {notice}
      </p>

      {conflicts.length > 0 ? (
        <ul className={styles.conflicts} data-testid="bindings-conflicts">
          {conflicts.map((conflict) => (
            <li key={conflict.code}>
              <WarningIcon size={18} />
              {conflict.message}
            </li>
          ))}
        </ul>
      ) : null}

      {ACTION_GROUPS.map((group) => (
        <section key={group.title} className={styles.bindingGroup} aria-label={group.title}>
          <h4 className={styles.groupTitle}>{group.title}</h4>
          <ul className={styles.bindingList}>
            {group.actions.map((action) => {
              const keys = bindings[action];
              const label = ACTION_LABELS[action];
              const capturing = capture !== null && capture.action === action ? capture : null;
              return (
                <li key={action} className={styles.bindingRow} data-testid={`binding-${action}`}>
                  <span className={styles.bindingLabel}>{label}</span>
                  <span className={styles.bindingKeys}>
                    {keys.length === 0 ? (
                      <span className={styles.noKey} data-testid={`binding-${action}-none`}>
                        No key
                      </span>
                    ) : null}
                    {keys.map((code, slot) => (
                      <button
                        key={code}
                        type="button"
                        className={styles.keyChip}
                        aria-label={`${label}: ${describeKey(code)}. Change this key`}
                        aria-pressed={capturing?.slot === slot}
                        data-testid={`binding-${action}-key-${slot}`}
                        data-code={code}
                        onClick={() => start(action, slot)}
                      >
                        {describeKey(code)}
                      </button>
                    ))}
                    {keys.length < MAX_KEYS_PER_ACTION ? (
                      <button
                        type="button"
                        className={`${styles.keyChip} ${styles.addKey}`}
                        aria-label={`Add a key for ${label}`}
                        aria-pressed={capturing?.slot === keys.length}
                        data-testid={`binding-${action}-add`}
                        onClick={() => start(action, keys.length)}
                      >
                        Add
                      </button>
                    ) : null}
                    {isCustomised(overrides, action) ? (
                      <button
                        type="button"
                        className={styles.resetOne}
                        aria-label={`Reset ${label} to its default key`}
                        title="Reset to the default"
                        data-testid={`binding-${action}-reset`}
                        onClick={() => {
                          updateSettings({ keyBindings: resetAction(overrides, action) });
                          returnFocusRef.current = `binding-${action}-key-0`;
                          finish(`${label}: back to ${resolveBindings(resetAction(overrides, action))[action].map(describeKey).join(', ')}.`);
                        }}
                      >
                        <ResetIcon size={18} />
                      </button>
                    ) : null}
                  </span>
                  {capturing !== null ? (
                    <CapturePanel
                      capture={capturing}
                      keyCount={keys.length}
                      onRemove={() => {
                        updateSettings({ keyBindings: removeKey(overrides, action, capturing.slot) });
                        returnFocusRef.current = `binding-${action}-key-0`;
                        finish(`${label}: ${describeKey(keys[capturing.slot])} removed.`);
                      }}
                      onConfirm={(code) => commit(action, capturing.slot, code)}
                      onRetry={() => setCapture({ phase: 'listening', action, slot: capturing.slot, message: null })}
                      onCancel={() => {
                        returnFocusRef.current = `binding-${action}-key-${capturing.slot}`;
                        finish('Cancelled: no key changed.');
                      }}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {unbound.length > 0 ? (
        <p className={styles.sectionHint} data-testid="bindings-unbound">
          Without a key: {unbound.map((action) => ACTION_LABELS[action]).join(', ')}.
        </p>
      ) : null}
    </div>
  );
}

interface CapturePanelProps {
  capture: Capture;
  keyCount: number;
  onRemove: () => void;
  onConfirm: (code: string) => void;
  onRetry: () => void;
  onCancel: () => void;
}

function CapturePanel({ capture, keyCount, onRemove, onConfirm, onRetry, onCancel }: CapturePanelProps) {
  const label = ACTION_LABELS[capture.action];
  const control = { [CAPTURE_CONTROL]: '' };
  if (capture.phase === 'confirm') {
    const key = describeKey(capture.code);
    return (
      <div className={`${styles.capture} ${styles.captureConflict}`} role="alert" data-testid="binding-conflict">
        <p className={styles.captureText}>
          <WarningIcon size={18} />
          <span data-testid="binding-conflict-message">
            {capture.message} Use it for {label} instead?
          </span>
        </p>
        <div className={styles.captureButtons}>
          <Button variant="primary" {...control} data-testid="binding-conflict-replace" onClick={() => onConfirm(capture.code)}>
            Use {key} here
          </Button>
          <Button {...control} data-testid="binding-conflict-retry" onClick={onRetry}>
            Choose another key
          </Button>
          <Button variant="ghost" {...control} data-testid="binding-cancel" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className={styles.capture} data-testid="binding-capture">
      <p className={styles.captureText} aria-live="assertive">
        <span className={styles.pulse} aria-hidden="true" />
        <span data-testid="binding-capture-prompt">Press a key for {label}. Esc cancels.</span>
      </p>
      {capture.message !== null ? (
        <p className={styles.captureRefused} role="alert" data-testid="binding-refused">
          <WarningIcon size={18} />
          {capture.message}
        </p>
      ) : null}
      <div className={styles.captureButtons}>
        {capture.slot < keyCount ? (
          <Button variant="danger" icon={<CloseIcon size={18} />} {...control} data-testid="binding-remove" onClick={onRemove}>
            Remove this key
          </Button>
        ) : null}
        <Button variant="ghost" {...control} data-testid="binding-cancel" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
