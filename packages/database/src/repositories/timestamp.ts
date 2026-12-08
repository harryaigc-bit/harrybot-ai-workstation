export function nowIso(): string {
  return new Date().toISOString();
}
export function toIso(date: Date): string {
  return date.toISOString();
}
export function fromIso(iso: string): Date {
  return new Date(iso);
}
export function isValidIso(value: string): boolean {
  const date = new Date(value);
  return !isNaN(date.getTime()) && value === date.toISOString();
}
