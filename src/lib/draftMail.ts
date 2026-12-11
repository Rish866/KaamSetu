// Approved introduction drafts are sent by the founder personally from Zoho Mail (KaamSetu never sends them).
// These helpers remove the copy-paste: one tap opens the email app with To, Subject and Body filled in, or copies
// the whole draft. Nothing is sent until the founder presses Send in their own mailbox.
export type DraftMail = { to: string; subject: string; text: string };

const EMAIL = /^[^\s@,;?&]+@[^\s@,;?&]+\.[^\s@,;?&]+$/;

/** mailto: link with To, Subject and Body, or null when the address is not a single plain email. */
export function mailtoFor(d: DraftMail): string | null {
  const to = (d.to ?? '').trim();
  if (!EMAIL.test(to)) return null;
  const q = `subject=${encodeURIComponent(d.subject ?? '')}&body=${encodeURIComponent((d.text ?? '').replace(/\r?\n/g, '\r\n'))}`;
  return `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?${q}`;
}

/** Plain text for pasting into any mail client. */
export function draftAsText(d: DraftMail): string {
  return `To: ${d.to}\nSubject: ${d.subject}\n\n${d.text}`;
}

/** Copies text on web (Clipboard API). Returns false where unavailable; the draft text stays selectable. */
export async function copyText(text: string): Promise<boolean> {
  try {
    const nav = (globalThis as { navigator?: { clipboard?: { writeText?: (t: string) => Promise<void> } } }).navigator;
    if (!nav?.clipboard?.writeText) return false;
    await nav.clipboard.writeText(text);
    return true;
  } catch { return false; }
}
