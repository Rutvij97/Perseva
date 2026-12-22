/** The most one frame of a cloud computer's screen, or one file read from it, may weigh. */
export const MAX_FRAME_BYTES = 8 * 1024 * 1024;

/** The body, or null once it passes `limit`: a chunked answer declares no length, so the cap is applied as it arrives. */
export async function readUpTo(res: Response, limit: number): Promise<Buffer | null> {
  if (!res.body) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
}
