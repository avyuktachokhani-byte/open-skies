import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './ui.module.css';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  /** Accessible name; also the tooltip. Required: the button shows only an icon. */
  label: string;
  icon: ReactNode;
  /** Toggle state (aria-pressed) for buttons that switch something on and off. */
  pressed?: boolean;
  /** Without the glass background (inside panels). */
  plain?: boolean;
}

/** A 44 x 44 px button that shows only an icon. */
export function IconButton({ label, icon, pressed, plain = false, className, type = 'button', title, ...rest }: IconButtonProps) {
  const classes = [styles.iconButton, plain ? styles.iconButtonPlain : undefined, className].filter(Boolean).join(' ');
  return (
    <button type={type} className={classes} aria-label={label} title={title ?? label} aria-pressed={pressed} {...rest}>
      {icon}
    </button>
  );
}
