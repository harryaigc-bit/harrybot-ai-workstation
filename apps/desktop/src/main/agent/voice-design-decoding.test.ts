import { expect, it } from 'vitest';
import { decodeEncodedAudioPayload } from './voice-design-provider';
it.each([
 ['deadbeef', 'base64', Buffer.from('deadbeef', 'base64')],
 ['deadbeef', 'hex', Buffer.from('deadbeef', 'hex')],
 ['abc', 'hex', Buffer.from('abc', 'base64')],
 ['SGVsbG8=', 'hex', Buffer.from('Hello')],
 ['data:audio/wav;base64,deadbeef', 'hex', Buffer.from('deadbeef', 'base64')],
] as const)('decodes %s using explicit %s semantics without truncation', (raw, encoding, expected) => {
 expect(decodeEncodedAudioPayload(raw, encoding)).toEqual(expected);
});
