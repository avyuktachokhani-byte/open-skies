/** Re-exports used by the hub tests, plus a secret generator in the wire format. */
export { CloseCode, isRoomCode, MAX_PLAYERS, PROTOCOL_VERSION } from '@/shared/protocol';
export { randomSecret as randomSecretForTests } from '@/server/ids';
