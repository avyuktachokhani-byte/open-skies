import { describe, expect, it } from 'vitest';
import {
  CHAT_MAX_LENGTH,
  isRoomCode,
  MAX_CLIENT_MESSAGE_BYTES,
  MAX_PLAYERS,
  NICK_MAX_LENGTH,
  parseRoomCode,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  roomCodeFromBytes,
  roomShareUrl,
  sanitizeChat,
  sanitizeLabel,
  sanitizeNick,
  sanitizeText,
  STATE_HZ,
} from '@/shared/protocol';

describe('limits', () => {
  it('are the ones the product specifies', () => {
    expect(MAX_PLAYERS).toBe(16);
    expect(NICK_MAX_LENGTH).toBe(20);
    expect(CHAT_MAX_LENGTH).toBe(200);
    expect(MAX_CLIENT_MESSAGE_BYTES).toBe(2048);
    expect(STATE_HZ).toBe(15);
    expect(ROOM_CODE_LENGTH).toBe(6);
  });

  it('room codes use 32 unambiguous symbols: A–Z and 2–9 without I, O, 0, 1', () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(32);
    expect(ROOM_CODE_ALPHABET).toMatch(/^[A-Z2-9]+$/);
    for (const forbidden of ['I', 'O', '0', '1']) {
      expect(ROOM_CODE_ALPHABET).not.toContain(forbidden);
    }
  });
});

describe('sanitizeText', () => {
  it('strips control characters, collapses whitespace and trims', () => {
    expect(sanitizeText('  hello\u0000\u0007   wor\u001bld \r\n\t again  ')).toEqual({ text: 'hello world again', length: 17 });
  });

  it('removes invisible formatting used for spoofing: zero-width, bidi overrides, BOM', () => {
    expect(sanitizeText('ad​min‮⁦﻿').text).toBe('admin');
    expect(sanitizeText('‮gnp.exe').text).toBe('gnp.exe');
  });

  it('removes unpaired surrogates but keeps real astral characters', () => {
    expect(sanitizeText('a\ud83db').text).toBe('ab');
    expect(sanitizeText('a\udc00b').text).toBe('ab');
    expect(sanitizeText('fly 🛩 high')).toEqual({ text: 'fly 🛩 high', length: 10 });
  });

  it('treats exotic spaces as spaces', () => {
    expect(sanitizeText('a  　b').text).toBe('a b');
  });
});

describe('nicknames, chat, labels', () => {
  it('nickname: 1–20 characters after sanitising, otherwise null', () => {
    expect(sanitizeNick('  Amelia   Earhart ')).toBe('Amelia Earhart');
    expect(sanitizeNick('')).toBeNull();
    expect(sanitizeNick('\u0001\u0002 \t')).toBeNull();
    expect(sanitizeNick('x'.repeat(20))).toBe('x'.repeat(20));
    expect(sanitizeNick('x'.repeat(21))).toBeNull();
    // Padding that sanitising removes does not count.
    expect(sanitizeNick(`   ${'x'.repeat(20)}​​  `)).toBe('x'.repeat(20));
    expect(sanitizeNick('✈'.repeat(20))).toBe('✈'.repeat(20));
  });

  it('chat: 1–200 characters after sanitising', () => {
    expect(sanitizeChat(' gear  down\n')).toBe('gear down');
    expect(sanitizeChat(' \n ')).toBeNull();
    expect(sanitizeChat('y'.repeat(200))).toHaveLength(200);
    expect(sanitizeChat('y'.repeat(201))).toBeNull();
  });

  it('chat keeps markup as plain text (escaping is the renderer’s job, nothing is interpreted here)', () => {
    expect(sanitizeChat('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>');
  });

  it('labels may be empty but not longer than 80 characters', () => {
    expect(sanitizeLabel('  ')).toBe('');
    expect(sanitizeLabel(' Mont   Blanc ')).toBe('Mont Blanc');
    expect(sanitizeLabel('z'.repeat(81))).toBeNull();
  });
});

describe('room codes', () => {
  it('validates', () => {
    expect(isRoomCode('ABCDEF')).toBe(true);
    expect(isRoomCode('Z9Y8X7')).toBe(true);
    for (const bad of ['ABCDE', 'ABCDEFG', 'abcdef', 'ABCDE0', 'ABCDE1', 'ABCDEI', 'ABCDEO', 'ABC EF', '', 42, null]) {
      expect(isRoomCode(bad)).toBe(false);
    }
  });

  it('parses what players type or paste', () => {
    expect(parseRoomCode(' abc-def ')).toBe('ABCDEF');
    expect(parseRoomCode('abc def')).toBe('ABCDEF');
    expect(parseRoomCode('https://openskies.example/?room=hjk234')).toBe('HJK234');
    expect(parseRoomCode('https://openskies.example/?e2e=1&room=HJK234#x')).toBe('HJK234');
    expect(parseRoomCode('ABCDE0')).toBeNull();
    expect(parseRoomCode('hello world')).toBeNull();
  });

  it('builds codes from random bytes without bias, and share links from codes', () => {
    expect(roomCodeFromBytes(new Uint8Array([0, 31, 32, 63, 255, 7]))).toBe('A9A99H');
    expect(() => roomCodeFromBytes(new Uint8Array(5))).toThrow(RangeError);
    const counts = new Map<string, number>();
    for (let byte = 0; byte < 256; byte += 1) {
      const symbol = roomCodeFromBytes(new Uint8Array(6).fill(byte))[0];
      counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
    }
    expect([...counts.values()]).toEqual(new Array(32).fill(8));
    expect(roomShareUrl('https://openskies.example/', 'HJK234')).toBe('https://openskies.example/?room=HJK234');
  });
});
