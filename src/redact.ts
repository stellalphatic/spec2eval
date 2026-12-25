/** Best-effort redaction. Unknown secret formats require author review. */
export function redact(text: string): { text: string; replacements: number } {
  let replacements = 0;
  const patterns = [
    /github_pat_[A-Za-z0-9_]+/g,
    /gh[pousr]_[A-Za-z0-9]{20,}/g,
    /\bsk-[A-Za-z0-9_-]{16,}/g,
    /\bAKIA[A-Z0-9]{16}\b/g,
    /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g,
    /(?:Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi,
    /(?:["']?(?:api[_-]?key|token|password|secret|authorization)["']?\s*[:=]\s*)["']?[^\s,"'}]+["']?/gi,
    /https?:\/\/[^\s/@:]+:[^\s/@]+@[^\s]+/g,
  ];
  for (const pattern of patterns)
    text = text.replace(pattern, () => {
      replacements++;
      return "[REDACTED]";
    });
  return { text, replacements };
}
