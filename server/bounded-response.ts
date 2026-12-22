// One way to read what another server sends back: chunk by chunk, given up on the moment it crosses its limit, so an
// oversized or endless body is never held whole.

/** The body, or null when it is larger than `maxBytes`. */
export async function bodyWithin(response: Response, maxBytes: number): Promise<Buffer | null> {
  const tooLarge = async (cancel: () => Promise<unknown> | undefined) => { await cancel()?.catch(() => {}); return null; };
  if (Number(response.headers.get("content-length") ?? 0) > maxBytes) return tooLarge(() => response.body?.cancel());
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > maxBytes) return tooLarge(() => reader.cancel());
    chunks.push(value);
  }
}

/** The body as text, or the caller's own error when it is larger than `maxBytes`. */
export async function textWithin(response: Response, maxBytes: number, tooLarge: () => Error): Promise<string> {
  const body = await bodyWithin(response, maxBytes);
  if (!body) throw tooLarge();
  return new TextDecoder().decode(body);
}
