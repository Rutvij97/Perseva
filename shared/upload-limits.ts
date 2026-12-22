/** One file kept in the attachment store: sent in a message by a person, or attached by a bot. It streams to disk on
 * the way in and back out on download, so this is a transport limit, not a memory one: Cloudflare's 100 MB request
 * ceiling, which a tunnel or a Cloud on your own server sits behind. The same number holds on every surface. */
export const FILE_MAX_BYTES = 100 * 1024 * 1024;
/** A file a person sends in pieces, each its own request under that ceiling: a video off a phone is larger than one
 * request may be. The piece size is what the page sends; the server takes up to twice that in one piece. */
export const LARGE_FILE_MAX_BYTES = 2 * 1024 * 1024 * 1024;
export const FILE_PART_BYTES = 16 * 1024 * 1024;
export const FILE_PART_MAX_BYTES = 2 * FILE_PART_BYTES;
/** From this size a file goes up in pieces even though one request could carry it: on a phone's connection a single
 * long request that drops loses everything sent, where a dropped piece costs only that piece. */
export const FILE_PIECES_FROM_BYTES = 8 * 1024 * 1024;
/** The piece size for those files: small enough to finish between a phone's connection changes. */
export const FILE_SMALL_PART_BYTES = 4 * 1024 * 1024;
/** Anything read whole into memory: an inline image or a video or audio preview in the browser, a voice note served
 * from memory. Larger files still save and download; they just do not play inline. */
export const PREVIEW_MAX_BYTES = 25 * 1024 * 1024;
export const BROWSER_UPLOAD_MAX_BYTES = 100 * 1024 * 1024;
const MEGABYTE = 1024 * 1024;
/** A limit in the same whole megabytes the person reads elsewhere ("100 MB"). */
export const limitMegabytes = (bytes: number): number => Math.round(bytes / MEGABYTE);
