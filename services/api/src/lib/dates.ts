const DAY_MS = 86_400_000;

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T00:00:00Z`);
  return toIsoDate(new Date(base.getTime() + days * DAY_MS));
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso}T00:00:00Z`).getTime();
  const to = new Date(`${toIso}T00:00:00Z`).getTime();
  return Math.round((to - from) / DAY_MS);
}

export function isDateWithin(date: string, start: string, end: string): boolean {
  return date >= start && date <= end;
}

export function parseDateOnly(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}

export function isExpired(isoDate: string, reference = todayIso()): boolean {
  return isoDate < reference;
}

export function addMonths(isoDate: string, months: number): string {
  const date = parseDateOnly(isoDate);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return toIsoDate(date);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function isFuture(value: string | Date): boolean {
  return new Date(value).getTime() > Date.now();
}

export function ageOnDate(dateOfBirth: string, reference: string): number {
  const birth = parseDateOnly(dateOfBirth);
  const ref = parseDateOnly(reference);
  let age = ref.getUTCFullYear() - birth.getUTCFullYear();
  const hadBirthday =
    ref.getUTCMonth() > birth.getUTCMonth() ||
    (ref.getUTCMonth() === birth.getUTCMonth() && ref.getUTCDate() >= birth.getUTCDate());
  if (!hadBirthday) age -= 1;
  return age;
}
