/**
 * Reads a request body with a hard cap: stops (and cancels the stream) as soon as more than `maxBytes` arrive, so an
 * oversized or chunked upload is never fully buffered.
 */
export async function readLimitedBody(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array | "too_large"> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return "too_large";
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

/** The largest legitimate body, 200 presence keys, is about 8 KB. */
export const JSON_MAX_BYTES = 16 * 1024;

/**
 * The JSON body of a request, or null when it is missing, malformed or larger than JSON_MAX_BYTES. The value is
 * untrusted: callers validate every field they read.
 */
export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    const bytes = await readLimitedBody(request.body, JSON_MAX_BYTES);
    return bytes === "too_large" ? null : JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
