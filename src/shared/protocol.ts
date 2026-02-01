/**
 * Tunnel message protocol over TCP.
 * Frame: [4 bytes length (big-endian, total frame size)][1 byte type][4 bytes requestId][N bytes payload]
 */

export const MSG_TYPE_REQUEST = 0x01;
export const MSG_TYPE_RESPONSE = 0x02;

const HEADER_SIZE = 9; // 4 length + 1 type + 4 requestId

export interface TunnelMessage {
  type: number;
  requestId: number;
  payload: Buffer;
}

/**
 * Encode a tunnel message: length (4) + type (1) + requestId (4) + payload.
 * Length is total frame size in bytes (header + payload).
 */
export function encodeTunnelMessage(
  type: number,
  requestId: number,
  payload: Buffer
): Buffer {
  const totalLength = HEADER_SIZE + payload.length;
  const buf = Buffer.allocUnsafe(totalLength);
  let offset = 0;
  buf.writeUInt32BE(totalLength, offset);
  offset += 4;
  buf.writeUInt8(type, offset);
  offset += 1;
  buf.writeUInt32BE(requestId >>> 0, offset);
  offset += 4;
  payload.copy(buf, offset);
  return buf;
}

/**
 * Decode tunnel messages from a buffer. Handles partial frames by returning
 * the parsed message and the remainder buffer. Caller should append new data
 * to remainder and call again.
 * Returns { message, remainder } or { message: null, remainder } if frame incomplete.
 */
export function decodeTunnelMessage(
  buffer: Buffer
): { message: TunnelMessage | null; remainder: Buffer } {
  if (buffer.length < HEADER_SIZE) {
    return { message: null, remainder: buffer };
  }
  const totalLength = buffer.readUInt32BE(0);
  if (buffer.length < totalLength) {
    return { message: null, remainder: buffer };
  }
  const type = buffer.readUInt8(4);
  const requestId = buffer.readUInt32BE(5);
  const payload = buffer.subarray(HEADER_SIZE, totalLength);
  const remainder = Buffer.from(buffer.subarray(totalLength));
  return {
    message: { type, requestId, payload },
    remainder,
  };
}
