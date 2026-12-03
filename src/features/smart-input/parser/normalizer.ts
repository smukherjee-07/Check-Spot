export function normalizeSmartInput(value: string): string {
  const spokenHours: Record<string, string> = {
    one: '1', two: '2', three: '3', four: '4', five: '5', six: '6',
    seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
  };
  return value
    .replace(/\b(at|by)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi, (_match, cue: string, hour: string) => `${cue} ${spokenHours[hour.toLowerCase()]}`)
    .replace(/(\d)\s*minut\b/gi, '$1 minute')
    .replace(/(\d)\s*mins?\b/gi, '$1 minutes')
    .replace(/(\d)\s*hrs?\b/gi, '$1 hours')
    .replace(/\b(\d{1,2})\.(\d{2})(\s*(?:am|pm))\b/gi, '$1:$2$3')
    .replace(/\s+/g, ' ')
    .trim();
}
