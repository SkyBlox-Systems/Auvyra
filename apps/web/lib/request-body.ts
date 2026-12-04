/**
 * A request's body, read only up to a limit. The Content-Length header can be left out or wrong, so
 * the body is counted as it arrives and dropped as soon as it's too long: a huge upload never ends
 * up in memory. Null when it's too long, or can't be read.
 */
export async function readLimitedText(request: Request, limit: number): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > limit) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
    if (done || !value) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** A small JSON body, 16 KB at most by default. Null for anything longer, or not JSON. */
export async function readLimitedJson(request: Request, limit = 16 * 1024): Promise<unknown> {
  const text = await readLimitedText(request, limit);
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
