import { describe, expect, it } from 'vitest';
import {
  ageText,
  chatDraft,
  chatTime,
  connectionProblemText,
  failureText,
  inviteFromSearch,
  playerCountText,
  publicRoomText,
  roomCodeFromInput,
} from '@/components/multiplayer/text';
import { CHAT_MAX_LENGTH, ERROR_CODES, type ErrorCode } from '@/shared/protocol';

describe('failure messages', () => {
  it('says what happened for each refusal, in the player\'s terms', () => {
    expect(failureText({ code: 'no-redis' })).toBe("Multiplayer isn't available on this server.");
    expect(failureText({ code: 'room-full', roomCode: 'ABC234' })).toBe('Room ABC234 is full: it already has 16 players.');
    expect(failureText({ code: 'room-not-found', roomCode: 'ABC234' })).toBe(
      'There is no room ABC234. Check the code, or ask for a new link: empty rooms close after a minute.',
    );
    expect(failureText({ code: 'room-not-found' })).toBe('That room does not exist any more.');
    expect(failureText({ code: 'version-mismatch' })).toMatch(/out of date.*Reload/);
    expect(failureText({ code: 'unreachable' })).toMatch(/cannot be reached/);
  });

  it('has a sentence for every error code the protocol knows', () => {
    for (const code of ERROR_CODES as readonly ErrorCode[]) {
      const text = failureText({ code });
      expect(text.length, code).toBeGreaterThan(10);
      expect(text, code).toMatch(/\.$/);
    }
  });

  it('long reconnects', () => {
    expect(connectionProblemText('connection-lost')).toBe('Connection to the room lost. Reconnecting…');
    expect(connectionProblemText('unreachable')).toBe('Cannot reach the multiplayer server. Still trying…');
  });
});

describe('room codes and links', () => {
  it('reads a code typed in any case or pasted as a whole link', () => {
    expect(roomCodeFromInput('abc234')).toBe('ABC234');
    expect(roomCodeFromInput('  https://example.com/?room=abc234  ')).toBe('ABC234');
    expect(roomCodeFromInput('ABC')).toBeNull();
    expect(roomCodeFromInput('ABC23O')).toBeNull();
  });

  it('finds the invite in the page address', () => {
    expect(inviteFromSearch('?room=ABC234')).toBe('ABC234');
    expect(inviteFromSearch('?e2e=1&room=abc234&world=fixture')).toBe('ABC234');
    expect(inviteFromSearch('?room=nonsense')).toBeNull();
    expect(inviteFromSearch('')).toBeNull();
  });
});

describe('chat input', () => {
  it('sends trimmed text and counts characters against the limit', () => {
    expect(chatDraft('  hello  ')).toEqual({ text: 'hello', length: 5, tooLong: false, counter: `5/${CHAT_MAX_LENGTH}` });
    expect(chatDraft('   ').text).toBeNull();
    const long = chatDraft('x'.repeat(CHAT_MAX_LENGTH + 1));
    expect(long.tooLong).toBe(true);
    expect(long.text).toBeNull();
    expect(chatDraft('x'.repeat(CHAT_MAX_LENGTH)).text).toHaveLength(CHAT_MAX_LENGTH);
  });

  it('counts an emoji as one character, like the server', () => {
    expect(chatDraft('hi 👋').length).toBe(4);
  });
});

describe('room list and times', () => {
  const NOW = Date.UTC(2026, 5, 21, 16, 0, 0);

  it('player counts and ages', () => {
    expect(playerCountText(3)).toBe('3 of 16 players');
    expect(ageText(NOW - 20_000, NOW)).toBe('just now');
    expect(ageText(NOW - 5 * 60_000, NOW)).toBe('5 min ago');
    expect(ageText(NOW - 125 * 60_000, NOW)).toBe('2 h ago');
    expect(ageText(NOW + 60_000, NOW)).toBe('just now');
    expect(publicRoomText({ code: 'ABC234', players: 2, maxPlayers: 16, createdAt: NOW - 3 * 60_000 }, NOW)).toBe(
      '2 of 16 players · opened 3 min ago',
    );
  });

  it('chat times as hours and minutes', () => {
    expect(chatTime(new Date(2026, 5, 21, 9, 5).getTime())).toBe('09:05');
  });
});
