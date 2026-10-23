/**
 * cryptoSha256.ts
 *
 * WebCrypto-based SHA-256 utility for computing exact content hashes
 * of scientific file bytes, ArrayBuffers, and Blobs.
 * Zero external dependencies.
 */

/**
 * Normalizes input to a WebCrypto-compatible Uint8Array<ArrayBuffer> view while preserving the
 * exact physical byte sequence (DATA-R1B-2):
 * - A Uint8Array spanning a full plain ArrayBuffer is re-viewed directly (zero copy, same bytes).
 * - A partial or SharedArrayBuffer-backed view is copied byte-for-byte into a fresh ArrayBuffer
 *   because crypto.subtle.digest cannot consume SharedArrayBuffer-backed storage.
 * No text encoding/decoding and no content reconstruction occurs in either branch.
 */
function toDigestReadyBytes(buffer: ArrayBuffer | Uint8Array): Uint8Array<ArrayBuffer> {
  if (buffer instanceof Uint8Array) {
    if (
      buffer.buffer instanceof ArrayBuffer &&
      buffer.byteOffset === 0 &&
      buffer.byteLength === buffer.buffer.byteLength
    ) {
      return new Uint8Array(buffer.buffer);
    }
    const copy = new ArrayBuffer(buffer.byteLength);
    new Uint8Array(copy).set(buffer);
    return new Uint8Array(copy);
  }
  return new Uint8Array(buffer);
}

/**
 * Computes a 64-character lowercase hexadecimal SHA-256 hash over an ArrayBuffer or Uint8Array.
 */
export async function computeSha256FromArrayBuffer(buffer: ArrayBuffer | Uint8Array): Promise<string> {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!cryptoObj || !cryptoObj.subtle) {
    throw new Error('WebCrypto API (crypto.subtle) is unavailable in this environment.');
  }

  const data = toDigestReadyBytes(buffer);
  const hashBuffer = await cryptoObj.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Computes SHA-256 over a Blob or File object.
 */
export async function computeSha256FromBlob(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  return computeSha256FromArrayBuffer(arrayBuffer);
}

/**
 * Computes SHA-256 over raw UTF-8 text string.
 * NOTE: Use computeSha256FromBlob or computeSha256FromArrayBuffer whenever physical source bytes exist.
 */
export async function computeSha256FromUtf8Text(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  return computeSha256FromArrayBuffer(data);
}
