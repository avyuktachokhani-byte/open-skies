'use client';

import { useId, useRef, type ReactNode, type RefObject } from 'react';
import { IconButton } from './IconButton';
import { CloseIcon } from './icons';
import { useModal } from './useModal';
import styles from './ui.module.css';

export interface DialogProps {
  /** Visible title; also the dialog's accessible name. */
  title: ReactNode;
  /** Escape, the close button and (with `closeOnBackdrop`) a click outside. Omit for a dialog that cannot be dismissed. */
  onClose?: () => void;
  /** Accessible name of the close button. Default "Close". */
  closeLabel?: string;
  children: ReactNode;
  /** Buttons along the bottom. */
  footer?: ReactNode;
  /** Next to the title (e.g. tabs or a status). */
  headerExtra?: ReactNode;
  size?: 'small' | 'normal' | 'large';
  initialFocus?: RefObject<HTMLElement | null>;
  closeOnBackdrop?: boolean;
  /** False while another overlay covers this one. */
  active?: boolean;
  testId?: string;
  bodyClassName?: string;
}

/**
 * A modal dialog over the game: dark glass panel, focus trapped inside, Escape closes, focus
 * returns to where it was. Keyboard and pointer input inside never reach the flight controls.
 * It sits under the attribution line, which stays visible (--credits-height).
 */
export function Dialog({
  title,
  onClose,
  closeLabel = 'Close',
  children,
  footer,
  headerExtra,
  size = 'normal',
  initialFocus,
  closeOnBackdrop = false,
  active = true,
  testId,
  bodyClassName,
}: DialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const handlers = useModal(panelRef, { onEscape: onClose, initialFocus, active });
  const sizeClass = size === 'small' ? styles.dialogSmall : size === 'large' ? styles.dialogLarge : undefined;

  return (
    <div
      className={styles.backdrop}
      onPointerDown={(event) => {
        handlers.onPointerDown(event);
        if (closeOnBackdrop && event.target === event.currentTarget) {
          onClose?.();
        }
      }}
      onWheel={handlers.onWheel}
      inert={!active}
      hidden={!active}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={[styles.panel, styles.dialog, sizeClass].filter(Boolean).join(' ')}
        data-testid={testId}
        onKeyDown={handlers.onKeyDown}
        onKeyUp={handlers.onKeyUp}
      >
        <div className={styles.dialogHeader}>
          <h2 id={titleId} className={styles.dialogTitle}>
            {title}
          </h2>
          {headerExtra}
          {onClose !== undefined ? (
            <IconButton plain label={closeLabel} icon={<CloseIcon />} onClick={onClose} data-testid="dialog-close" />
          ) : null}
        </div>
        <div className={[styles.dialogBody, bodyClassName].filter(Boolean).join(' ')}>{children}</div>
        {footer !== undefined ? <div className={styles.dialogFooter}>{footer}</div> : null}
      </div>
    </div>
  );
}
