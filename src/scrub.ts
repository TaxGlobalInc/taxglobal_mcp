// Defence in depth: contact details and ID numbers are removed from any free text that passes through, even though
// the allow-list already drops the fields that normally hold them.
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SSN = /\b\d{3}[-\s]\d{2}[-\s]\d{4}\b/g;
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const STREET =
  /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){0,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Way|Suite|Ste|Highway|Hwy|Parkway|Pkwy|Place|Pl)\b\.?/gi;

export function scrubText(input: string): string {
  return input
    .replace(EMAIL, "")
    .replace(SSN, "")
    .replace(STREET, "")
    .replace(PHONE, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
