import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import styles from './ui.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  /** 'large' is the 52 px call to action (Fly, Resume). */
  size?: 'normal' | 'large';
  /** Icon before the label. */
  icon?: ReactNode;
  /** Full width of the container. */
  block?: boolean;
  /** Label left-aligned (menu lists). */
  alignStart?: boolean;
}

const VARIANT_CLASS: Record<ButtonVariant, string | undefined> = {
  primary: styles.primary,
  secondary: undefined,
  ghost: styles.ghost,
  danger: styles.danger,
};

/** A text button, at least 44 px high. `type` defaults to "button". */
export function Button({
  variant = 'secondary',
  size = 'normal',
  icon,
  block = false,
  alignStart = false,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const classes = [
    styles.button,
    VARIANT_CLASS[variant],
    size === 'large' ? styles.large : undefined,
    block ? styles.block : undefined,
    alignStart ? styles.alignStart : undefined,
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button type={type} className={classes} {...rest}>
      {icon}
      {children}
    </button>
  );
}
