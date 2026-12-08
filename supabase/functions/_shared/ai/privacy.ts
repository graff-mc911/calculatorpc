// Minimise personal data sent to the external AI provider (ТЗ етап 15).
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g;
// +34 600 123 456, 0044 20..., (067) 123-45-67 — at least 9 digits incl. separators
const PHONE = /(?:\+|00)?\d[\d ()-]{7,}\d/g;
const CARD = /\b(?:\d[ -]?){13,19}\b/g;

export function redactPII(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(IBAN, '[iban]')
    .replace(CARD, (m) => (m.replace(/\D/g, '').length >= 13 ? '[card]' : m))
    .replace(PHONE, (m) => (m.replace(/\D/g, '').length >= 9 ? '[phone]' : m));
}
