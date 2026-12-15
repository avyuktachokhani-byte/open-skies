import type { HTMLAttributes } from 'react';
import styles from './ui.module.css';

/** A dark glass surface (the brief's panel style). */
export function Panel({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={[styles.panel, className].filter(Boolean).join(' ')} {...rest} />;
}
