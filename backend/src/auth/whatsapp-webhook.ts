import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export interface WhatsAppText {
  /** Digits only, such as 8801712345678. Null when WhatsApp hides the number. */
  from: string | null;
  text: string;
}

/** Compares without showing, through its speed, how much was right. */
export function sameText(given: unknown, expected: string) {
  if (typeof given !== 'string') return false;
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

/** Meta signs the exact bytes it sent, so the raw body is needed, not the parsed one. */
export function isSignedByMeta(
  rawBody: Buffer | undefined,
  signature: string | undefined,
  appSecret: string,
) {
  if (!rawBody) return false;
  const expected = createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');
  return sameText(signature, `sha256=${expected}`);
}

const list = (value: unknown): any[] =>
  Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : [];

/** Takes the text messages out of a webhook call and ignores everything else. */
export function readTexts(body: unknown): WhatsAppText[] {
  return list((body as any)?.entry)
    .flatMap((entry) => list(entry.changes))
    .filter((change) => change.field === 'messages')
    .flatMap((change) => list(change.value?.messages))
    .filter((m) => m.type === 'text' && typeof m.text?.body === 'string')
    .map((m) => ({
      // People with a WhatsApp username may arrive without "from".
      from: typeof m.from === 'string' && m.from ? m.from : null,
      text: m.text.body,
    }));
}
