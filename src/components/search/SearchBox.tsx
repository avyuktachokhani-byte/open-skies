'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CloseIcon, LocateIcon, MapPinIcon, PlaneIcon } from '@/components/ui/icons';
import { useKeyboardHints } from '@/components/ui/useKeyboardHints';
import { GAZETTEER_CREDITS } from '@/data/gazetteer/credits';
import { coordinateResult, searchPlaces, type SearchResult, type SearchResultKind } from '@/data/gazetteer/search';
import { useClientGazetteer } from './clientGazetteer';
import { LandmarkIcon, SearchIcon } from './icons';
import { searchServer } from './searchApi';
import styles from './search.module.css';

export interface SearchBoxProps {
  /** A result was chosen (click, tap, or Enter on a highlighted suggestion). */
  onSelect: (result: SearchResult) => void;
  /** Visible label above the box. */
  label?: string;
  autoFocus?: boolean;
  /** Most suggestions shown while typing. */
  limit?: number;
}

const KIND_LABEL: Record<SearchResultKind, string> = {
  coordinates: 'Coordinates',
  landmark: 'Landmark',
  city: 'Place',
  airport: 'Airport',
  address: 'Address',
};

function KindIcon({ kind }: { kind: SearchResultKind }) {
  switch (kind) {
    case 'coordinates':
      return <LocateIcon className={styles.optionIcon} />;
    case 'landmark':
      return <LandmarkIcon className={styles.optionIcon} />;
    case 'airport':
      return <PlaneIcon className={styles.optionIcon} />;
    default:
      return <MapPinIcon className={styles.optionIcon} />;
  }
}

/** Credits for what the list shows (licence requirement for GeoNames, Nominatim). */
function localCredits(results: readonly SearchResult[]): string[] {
  const credits = new Set<string>();
  for (const result of results) {
    if (result.kind === 'city') credits.add(GAZETTEER_CREDITS.geonames.short);
    if (result.kind === 'airport') credits.add(GAZETTEER_CREDITS.ourAirports.short);
  }
  return [...credits];
}

type ServerState =
  | { phase: 'idle' }
  | { phase: 'searching'; query: string }
  | {
      phase: 'done';
      query: string;
      results: SearchResult[];
      message: string | null;
      note: string | null;
      attribution: string[];
    }
  | { phase: 'error'; query: string; message: string };

/**
 * Place search (owner's spec, "Search box (place, address or coordinates)"):
 *  - while typing, suggestions come from the gazetteer in the browser (landmarks, cities,
 *    airports by name or code) and coordinates are recognised at once — no request per keystroke;
 *  - Enter (with no suggestion highlighted) or the Search button asks GET /api/geocode, which may
 *    also look up street addresses; "No places found for …" when nothing matches;
 *  - arrow keys move through the list, Enter or a tap picks; Escape clears the text first.
 * A WAI-ARIA combobox with a listbox of options.
 */
export function SearchBox({ onSelect, label = 'Search for a place', autoFocus = false, limit = 8 }: SearchBoxProps) {
  const id = useId();
  // "Press Enter" on a keyboard; on a touch-only device the Search button (or the on-screen keyboard's own).
  const submitHint = useKeyboardHints() ? 'Press Enter' : 'Tap Search';
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [text, setText] = useState('');
  const [active, setActive] = useState(-1);
  const [server, setServer] = useState<ServerState>({ phase: 'idle' });
  const [wantsData, setWantsData] = useState(autoFocus);
  const { status, gazetteer, retry } = useClientGazetteer(wantsData);

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [autoFocus]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const trimmed = text.trim();
  const suggestions = useMemo(() => {
    if (trimmed === '') {
      return [];
    }
    if (gazetteer === null) {
      // Coordinates need no data.
      const coordinates = coordinateResult(trimmed);
      return coordinates === null ? [] : [coordinates];
    }
    return searchPlaces(gazetteer.searchIndex(), trimmed, limit);
  }, [gazetteer, trimmed, limit]);

  const showingServer = server.phase === 'done' && server.query === trimmed;
  const options = showingServer ? server.results : server.phase === 'idle' ? suggestions : [];
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-option-${index}`;

  const runServerSearch = async () => {
    if (trimmed === '') {
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setActive(-1);
    setServer({ phase: 'searching', query: trimmed });
    try {
      const outcome = await searchServer(trimmed, controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      if (outcome.kind === 'ok') {
        const { results, message, note, attribution } = outcome.response;
        setServer({ phase: 'done', query: trimmed, results, message, note, attribution });
      } else {
        setServer({ phase: 'error', query: trimmed, message: outcome.message });
      }
    } catch {
      // Aborted by a newer search or by closing: nothing to show.
    }
  };

  const choose = (result: SearchResult) => {
    abortRef.current?.abort();
    setText(result.name);
    setServer({ phase: 'idle' });
    setActive(-1);
    onSelect(result);
  };

  const onChange = (value: string) => {
    abortRef.current?.abort();
    setText(value);
    setActive(-1);
    setServer({ phase: 'idle' });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length === 0) {
        return;
      }
      event.preventDefault();
      // Cycles through the options and back to the text (-1).
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const slots = options.length + 1;
      setActive((current) => ((current + 1 + step + slots) % slots) - 1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (active >= 0 && active < options.length) {
        choose(options[active]);
      } else {
        void runServerSearch();
      }
      return;
    }
    if (event.key === 'Escape' && text !== '') {
      // Clears the box; the dialog or menu around it does not close.
      event.preventDefault();
      event.stopPropagation();
      onChange('');
    }
  };

  const credits = showingServer ? server.attribution : localCredits(options);
  let statusText: ReactNode = null;
  if (server.phase === 'searching' && server.query === trimmed) {
    statusText = 'Searching…';
  } else if (server.phase === 'error' && server.query === trimmed) {
    statusText = <span className={styles.statusError}>{server.message}</span>;
  } else if (showingServer) {
    statusText = (
      <>
        {server.message !== null ? <span className={styles.statusEmpty}>{server.message}</span> : null}
        {server.note !== null ? <span className={styles.statusNote}>{server.note}</span> : null}
      </>
    );
  } else if (trimmed !== '' && status === 'loading' && suggestions.length === 0) {
    statusText = 'Loading place names…';
  } else if (trimmed !== '' && status === 'failed' && suggestions.length === 0) {
    statusText = (
      <>
        Place names could not be loaded. {submitHint} to search on the server, or{' '}
        <button type="button" className={styles.linkButton} onClick={retry}>
          try again
        </button>
        .
      </>
    );
  } else if (trimmed !== '' && status === 'ready' && suggestions.length === 0) {
    statusText = `No match yet. ${submitHint} to search addresses and more places.`;
  }
  const expanded = options.length > 0;
  const activeIndex = active >= 0 && active < options.length ? active : -1;

  return (
    <div className={styles.search} data-testid="search">
      <label className={styles.label} htmlFor={`${id}-input`}>
        {label}
      </label>
      <form
        className={styles.bar}
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          void runServerSearch();
        }}
      >
        <SearchIcon className={styles.barIcon} />
        <input
          ref={inputRef}
          id={`${id}-input`}
          className={styles.input}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={120}
          placeholder="City, airport, landmark, address or 48.858, 2.294"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
          aria-describedby={`${id}-status`}
          value={text}
          data-testid="search-input"
          onFocus={() => setWantsData(true)}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {text !== '' ? (
          <button
            type="button"
            className={styles.clear}
            aria-label="Clear search"
            data-testid="search-clear"
            onClick={() => {
              onChange('');
              inputRef.current?.focus();
            }}
          >
            <CloseIcon size={18} />
          </button>
        ) : null}
        <button type="submit" className={styles.submit} disabled={trimmed === ''} data-testid="search-submit">
          Search
        </button>
      </form>

      <p id={`${id}-status`} className={styles.status} role="status" aria-live="polite" data-testid="search-status">
        {statusText}
      </p>

      <ul id={listId} role="listbox" aria-label="Places found" className={styles.options} data-testid="search-results" hidden={!expanded}>
        {options.map((result, index) => (
          <li
            key={`${result.source}-${result.id}`}
            id={optionId(index)}
            role="option"
            aria-selected={index === activeIndex}
            className={styles.option}
            data-testid="search-option"
            data-result-id={result.id}
            data-kind={result.kind}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => choose(result)}
            onMouseEnter={() => setActive(index)}
          >
            <KindIcon kind={result.kind} />
            <span className={styles.optionText}>
              <span className={styles.optionName}>{result.name}</span>
              <span className={styles.optionDetail}>{result.detail}</span>
            </span>
            <span className={styles.optionKind}>{KIND_LABEL[result.kind]}</span>
          </li>
        ))}
      </ul>

      {credits.length > 0 ? (
        <p className={styles.credits} data-testid="search-credits">
          {credits.join(' · ')}
        </p>
      ) : null}
    </div>
  );
}
