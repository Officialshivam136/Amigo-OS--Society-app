const MB = 1024 * 1024;

export const UPLOAD_RULES = {
  image: { types: ['image/jpeg', 'image/png', 'image/webp'] as const, maxBytes: 10 * MB },
  video: { types: ['video/mp4', 'video/quicktime', 'video/webm'] as const, maxBytes: 50 * MB },
  /** Per complaint, across photos and video. */
  maxAttachmentsPerComplaint: 8,
  maxVideosPerComplaint: 1,
} as const;

export type AllowedMime =
  (typeof UPLOAD_RULES.image.types)[number] | (typeof UPLOAD_RULES.video.types)[number];

export const isVideoMime = (m: string) =>
  (UPLOAD_RULES.video.types as readonly string[]).includes(m);
export const isAllowedMime = (m: string): m is AllowedMime =>
  (UPLOAD_RULES.image.types as readonly string[]).includes(m) || isVideoMime(m);
export const maxBytesFor = (m: string) =>
  isVideoMime(m) ? UPLOAD_RULES.video.maxBytes : UPLOAD_RULES.image.maxBytes;

const ascii = (b: Uint8Array, start: number, text: string) =>
  b.length >= start + text.length && [...text].every((c, i) => b[start + i] === c.charCodeAt(0));

/**
 * Identifies a file from its first bytes. A declared Content-Type is only a claim; this is the truth.
 * Returns null for anything that is not an allowed photo/video format.
 */
export function sniffMime(head: Uint8Array): AllowedMime | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head[0] === 0x89 && ascii(head, 1, 'PNG') && head[4] === 0x0d && head[5] === 0x0a)
    return 'image/png';
  if (ascii(head, 0, 'RIFF') && ascii(head, 8, 'WEBP')) return 'image/webp';
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3)
    return 'video/webm';
  if (ascii(head, 4, 'ftyp')) return ascii(head, 8, 'qt  ') ? 'video/quicktime' : 'video/mp4';
  return null;
}
