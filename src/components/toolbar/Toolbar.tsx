'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { ChevronLeftIcon, MoreIcon } from '@/components/ui/icons';
import { arrangeToolbar } from './arrange';
import { TOOLBAR_ITEMS, type ToolbarItem } from './items';
import { ToolbarPlacementContext } from './ToolbarButton';
import styles from './toolbar.module.css';

/**
 * Narrow screens (phones in portrait) and short ones (phones held sideways, where the bar shares
 * the top row with the heading and the place name), where the bar may move buttons into "More"
 * (./arrange.ts).
 */
const COMPACT_QUERY = '(max-width: 720px), (max-height: 500px)';

function subscribeCompact(onChange: () => void): () => void {
  const query = window.matchMedia(COMPACT_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function readCompact(): boolean {
  return window.matchMedia(COMPACT_QUERY).matches;
}

function readCompactOnServer(): boolean {
  return false;
}

/** The in-flight toolbar, top right. Buttons come from TOOLBAR_ITEMS (items.tsx). */
export function Toolbar() {
  const compact = useSyncExternalStore(subscribeCompact, readCompact, readCompactOnServer);
  const { bar, more } = arrangeToolbar(TOOLBAR_ITEMS, compact);
  const last = bar.at(-1);
  const leading = more.length > 0 && last !== undefined ? bar.slice(0, -1) : bar;

  return (
    <nav className={styles.toolbar} aria-label="Flight toolbar" data-testid="toolbar">
      <ToolbarPlacementContext value="bar">
        {leading.map((item) => (
          <item.Component key={item.id} />
        ))}
        {more.length > 0 ? <MoreMenu items={more} /> : null}
        {more.length > 0 && last !== undefined ? <last.Component key={last.id} /> : null}
      </ToolbarPlacementContext>
    </nav>
  );
}

const ROOT_SELECTOR = '[data-testid="game-root"]';

/**
 * While the "More" list is open, publishes where it ends as `--more-menu-bottom` (pixels from the
 * top of the game) on the game root, so the HUD can move what sits under it on a phone (the place
 * name, warnings) down below it instead of being covered (hud.module.css).
 */
function usePublishMenuBottom(menu: HTMLElement | null): void {
  useLayoutEffect(() => {
    const root = menu?.closest<HTMLElement>(ROOT_SELECTOR) ?? null;
    if (menu === null || root === null) {
      return undefined;
    }
    const publish = () => {
      const bottom = Math.ceil(menu.getBoundingClientRect().bottom - root.getBoundingClientRect().top);
      root.style.setProperty('--more-menu-bottom', `${Math.max(bottom, 0)}px`);
    };
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(menu);
    window.addEventListener('resize', publish);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', publish);
      root.style.removeProperty('--more-menu-bottom');
    };
  }, [menu]);
}

function MoreMenu({ items }: { items: ToolbarItem[] }) {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<HTMLDivElement | null>(null);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  usePublishMenuBottom(open ? menu : null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    rootRef.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      // Closes this list only; the pause menu must not open as well.
      event.stopPropagation();
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const entries = [...(rootRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
      const index = entries.indexOf(document.activeElement as HTMLElement);
      const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length;
      entries[next]?.focus();
    }
  };

  return (
    <div ref={rootRef} className={styles.more} onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.barButton}
        aria-label="More tools"
        title="More tools"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        data-testid="toolbar-more"
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <ChevronLeftIcon /> : <MoreIcon />}
      </button>
      {open ? (
        <div
          ref={setMenu}
          id={menuId}
          role="menu"
          aria-label="More tools"
          className={styles.menu}
          data-testid="toolbar-more-menu"
          onClick={() => setOpen(false)}
        >
          <ToolbarPlacementContext value="list">
            {items.map((item) => (
              <item.Component key={item.id} />
            ))}
          </ToolbarPlacementContext>
        </div>
      ) : null}
    </div>
  );
}
