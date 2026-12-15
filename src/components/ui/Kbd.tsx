import styles from './ui.module.css';

/** A key cap, e.g. <Kbd>Left Shift</Kbd>. */
export function Kbd({ children }: { children: string }) {
  return <kbd className={styles.kbd}>{children}</kbd>;
}

/** Text only screen readers hear. */
export function VisuallyHidden({ children }: { children: string }) {
  return <span className={styles.visuallyHidden}>{children}</span>;
}
