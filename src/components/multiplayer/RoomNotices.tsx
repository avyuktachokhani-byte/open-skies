'use client';

import { useEffect } from 'react';
import { CloseIcon } from '@/components/ui/icons';
import { dismissNotice, useMultiplayerStore, type Notice } from '@/state/multiplayerStore';
import { connectionProblemText } from './text';
import styles from './multiplayer.module.css';

/** How long a notice ("Sam joined the room.") stays on screen. */
export const NOTICE_MS = 6000;

/**
 * In flight, top left: the "Reconnecting…" banner (only when the connection has been down for
 * more than two seconds: the short reconnects of normal server moves are not shown) and short
 * notices about the room (joins, leaves, host changes, "go to", a session that ended).
 */
export function RoomNotices() {
  const problem = useMultiplayerStore((state) => state.connectionProblem);
  const online = useMultiplayerStore((state) => state.phase === 'online');
  const notices = useMultiplayerStore((state) => state.notices);
  if ((problem === null || !online) && notices.length === 0) {
    return null;
  }
  return (
    <div className={styles.notices} data-testid="mp-notices">
      {problem !== null && online ? (
        <div className={`${styles.notice} ${styles.noticeWarn}`} role="status" data-testid="mp-connection-banner">
          <span className={styles.spinner} aria-hidden="true" />
          <span>{connectionProblemText(problem)}</span>
        </div>
      ) : null}
      <div role="status" aria-live="polite" className={styles.noticeList}>
        {notices.map((notice) => (
          <NoticeView key={notice.id} notice={notice} />
        ))}
      </div>
    </div>
  );
}

function NoticeView({ notice }: { notice: Notice }) {
  useEffect(() => {
    const timer = window.setTimeout(() => dismissNotice(notice.id), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice.id]);
  return (
    <div className={notice.tone === 'warn' ? `${styles.notice} ${styles.noticeWarn}` : styles.notice} data-testid="mp-notice">
      <span className={styles.noticeText}>{notice.text}</span>
      <button type="button" className={styles.noticeClose} aria-label="Dismiss" onClick={() => dismissNotice(notice.id)}>
        <CloseIcon size={16} />
      </button>
    </div>
  );
}
