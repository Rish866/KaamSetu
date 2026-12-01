// Content sniffing before upload: the declared MIME type (from the file name/picker) must match the file's first bytes.
// Same rules as the resume worker's structural check (supabase/functions/_shared/resume-core.ts). This is a fast,
// friendly first line; the worker re-checks every resume and the storage buckets limit declared types and sizes.

const starts = (b: Uint8Array, sig: number[], at = 0) => b.length >= at + sig.length && sig.every((x, i) => b[at + i] === x);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

const SIGNATURES: Record<string, (b: Uint8Array) => boolean> = {
  'application/pdf': (b) => starts(b, ascii('%PDF-')),
  // DOCX is a ZIP container (local file header PK\x03\x04).
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': (b) => starts(b, [0x50, 0x4b, 0x03, 0x04]),
  'image/png': (b) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/jpeg': (b) => starts(b, [0xff, 0xd8, 0xff]),
  'image/webp': (b) => starts(b, ascii('RIFF')) && starts(b, ascii('WEBP'), 8),
};

/** True when the bytes look like the declared type. Unknown types are refused. */
export function matchesSignature(bytes: ArrayBuffer | Uint8Array, mime: string): boolean {
  const check = SIGNATURES[mime];
  return Boolean(check) && check(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
}
