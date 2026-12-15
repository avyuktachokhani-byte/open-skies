'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { useKeyboardHints } from '@/components/ui/useKeyboardHints';
import styles from './toolbar.module.css';

/** Where a toolbar button is drawn: on the bar (icon only) or in the "More" list (icon and label). */
export type ToolbarPlacement = 'bar' | 'list';

export const ToolbarPlacementContext = createContext<ToolbarPlacement>('bar');

export interface ToolbarButtonProps {
  /** Accessible name, tooltip, and the visible label in the "More" list. */
  label: string;
  icon: ReactNode;
  onPress: () => void;
  /** For buttons that show whether something is open / on (aria-pressed). */
  pressed?: boolean;
  /** Keyboard shortcut shown in the tooltip and the "More" list, e.g. "C" (not on touch-only devices). */
  shortcut?: string;
  testId?: string;
  /**
   * A count drawn on the button (e.g. unread chat messages); nothing when 0 or absent. Decorative:
   * put the same information in `label`.
   */
  badge?: number;
}

/** The count of a badge as drawn: "99+" above 99. */
function badgeText(count: number): string {
  return count > 99 ? '99+' : String(count);
}

/**
 * The one button component every toolbar item uses (see items.tsx). It renders as a 44 px icon
 * button on the bar and as a labelled row when the toolbar has moved it into its "More" list.
 */
export function ToolbarButton({ label, icon, onPress, pressed, shortcut: key, testId, badge }: ToolbarButtonProps) {
  const placement = useContext(ToolbarPlacementContext);
  const shortcut = useKeyboardHints() ? key : undefined;
  const tooltip = shortcut === undefined ? label : `${label} (${shortcut})`;
  const count =
    badge !== undefined && badge > 0 ? (
      <span className={styles.badge} aria-hidden="true" data-testid={testId === undefined ? undefined : `${testId}-badge`}>
        {badgeText(badge)}
      </span>
    ) : null;
  if (placement === 'list') {
    return (
      <button
        type="button"
        role={pressed === undefined ? 'menuitem' : 'menuitemcheckbox'}
        className={styles.listButton}
        onClick={onPress}
        aria-checked={pressed}
        data-testid={testId}
      >
        {icon}
        <span className={styles.listLabel}>{label}</span>
        {count}
        {shortcut !== undefined ? (
          <span className={styles.listShortcut} data-testid="toolbar-shortcut">
            {shortcut}
          </span>
        ) : null}
      </button>
    );
  }
  return (
    <button
      type="button"
      className={styles.barButton}
      onClick={onPress}
      aria-label={label}
      aria-pressed={pressed}
      title={tooltip}
      data-testid={testId}
    >
      {icon}
      {count}
    </button>
  );
}
