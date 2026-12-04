/**
 * Integer-cent arithmetic helpers. Values arrive as decimal strings, are
 * converted to integer cents for exact addition/subtraction, and serialised
 * back to two-decimal strings. No floating-point money operations.
 */

export function toCents(value: string | number): number {
  const text = typeof value === 'number' ? value.toFixed(2) : value.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error(`Invalid money value: ${value}`);
  const [, sign, whole, fraction = ''] = match;
  const cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
  return sign === '-' ? -cents : cents;
}

export function fromCents(cents: number): string {
  if (!Number.isFinite(cents)) throw new Error('Invalid cents value');
  const rounded = Math.round(cents);
  const sign = rounded < 0 ? '-' : '';
  const absolute = Math.abs(rounded);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}

export function addMoney(...values: Array<string | number>): string {
  return fromCents(values.reduce<number>((total, value) => total + toCents(value), 0));
}

export function subtractMoney(left: string | number, right: string | number): string {
  return fromCents(toCents(left) - toCents(right));
}

export function minMoney(...values: Array<string | number>): string {
  return fromCents(Math.min(...values.map(toCents)));
}

export function maxMoney(...values: Array<string | number>): string {
  return fromCents(Math.max(...values.map(toCents)));
}

export function compareMoney(left: string | number, right: string | number): number {
  return toCents(left) - toCents(right);
}

export function isPositiveMoney(value: string | number): boolean {
  return toCents(value) > 0;
}

export function clampMoney(value: string | number, min: string | number, max: string | number): string {
  const cents = toCents(value);
  return fromCents(Math.min(toCents(max), Math.max(toCents(min), cents)));
}

export function sumMoney(values: Array<string | number>): string {
  return addMoney(...values);
}

export function assertMoneyWithin(value: string | number, max: string | number, label: string): void {
  if (toCents(value) > toCents(max)) {
    throw new Error(`${label} exceeds the permitted maximum of ${max}`);
  }
}
