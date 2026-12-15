'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { roomShareUrl } from '@/shared/protocol';
import { CopyIcon } from './icons';
import styles from './multiplayer.module.css';

type CopyState = 'idle' | 'copied' | 'selected';

/** How long "Copied" stays on the button. */
const COPIED_MS = 2000;

/**
 * The room's share link (`<origin>/?room=CODE`) in a read-only field, with Copy. Where the
 * clipboard cannot be written (permission refused, insecure page), the link is selected
 * instead so the player can copy it themselves.
 */
export function ShareLink({ code, compact = false }: { code: string; compact?: boolean }) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<CopyState>('idle');
  const [origin, setOrigin] = useState<string | null>(null);

  useEffect(() => {
    // The page's own address (client only, so server and first client render agree).
    const timer = window.setTimeout(() => setOrigin(window.location.origin), 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (state === 'idle') {
      return undefined;
    }
    const timer = window.setTimeout(() => setState('idle'), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  const link = origin === null ? '' : roomShareUrl(origin, code);

  const selectLink = () => {
    inputRef.current?.focus();
    inputRef.current?.select();
    setState('selected');
  };

  const copy = async () => {
    if (link === '') {
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      setState('copied');
    } catch {
      selectLink();
    }
  };

  return (
    <div className={compact ? `${styles.share} ${styles.shareCompact}` : styles.share}>
      <label htmlFor={id} className={styles.fieldLabel}>
        Invite link
      </label>
      <div className={styles.shareRow}>
        <input
          ref={inputRef}
          id={id}
          className={`${styles.input} ${styles.shareInput}`}
          value={link}
          readOnly
          spellCheck={false}
          aria-describedby={`${id}-status`}
          data-testid="room-share-link"
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button icon={<CopyIcon size={18} />} disabled={link === ''} data-testid="room-copy" onClick={() => void copy()}>
          {state === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p id={`${id}-status`} className={styles.fieldHint} aria-live="polite" data-testid="room-copy-status">
        {state === 'copied'
          ? 'Link copied. Send it to your friends.'
          : state === 'selected'
            ? 'Copying is blocked here: press Ctrl+C (or ⌘C) to copy the selected link.'
            : 'Anyone with the link or the code can join.'}
      </p>
    </div>
  );
}
