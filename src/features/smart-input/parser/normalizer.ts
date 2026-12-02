export function normalizeSmartInput(value: string): string {
  return value
    .replace(/(\d)\s*minut\b/gi, '$1 minute')
    .replace(/(\d)\s*mins?\b/gi, '$1 minutes')
    .replace(/(\d)\s*hrs?\b/gi, '$1 hours')
    .replace(/\b(\d{1,2})\.(\d{2})(\s*(?:am|pm))\b/gi, '$1:$2$3')
    .replace(/\s+/g, ' ')
    .trim();
}
