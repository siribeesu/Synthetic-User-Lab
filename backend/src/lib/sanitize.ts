/**
 * Prompt injection sanitization and URL validation utilities.
 * Uploaded documents and external website content are untrusted data.
 */

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/gi,
  /disregard\s+(all\s+)?prior\s+instructions/gi,
  /system\s*:\s*you\s+are\s+now/gi,
  /<\s*\/?\s*system\s*>/gi,
  /override\s+safety\s+constraints/gi,
  /reveal\s+(your\s+)?(api\s+key|system\s+prompt|secret)/gi,
];

export function sanitizeUntrustedText(raw: string, maxLength = 50000): string {
  if (!raw) return '';
  let cleaned = raw.slice(0, maxLength);
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, '[REDACTED_UNTRUSTED_DIRECTIVE]');
  }
  return cleaned.trim();
}

export function validateSafeExternalUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http and https URLs are permitted');
  }
  const host = parsed.hostname.toLowerCase();
  // Prevent SSRF to cloud metadata or local internal services unless explicitly localhost test app
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal')
  ) {
    throw new Error('Access to internal metadata hosts is blocked');
  }
  return parsed.toString();
}
