export function formatMoney(value: string | number | null | undefined, currency = 'USD'): string {
  if (value === null || value === undefined || value === '') return '—';
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(numeric);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function humanise(value: string | null | undefined): string {
  if (!value) return '—';
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const TONES: Record<string, string> = {
  active: 'badge-green',
  approved: 'badge-green',
  paid: 'badge-green',
  verified: 'badge-green',
  settled: 'badge-blue',
  quoted: 'badge-blue',
  success: 'badge-green',
  under_review: 'badge-amber',
  submitted: 'badge-amber',
  completeness_check: 'badge-amber',
  pending: 'badge-amber',
  processing: 'badge-amber',
  info_requested: 'badge-amber',
  appealing: 'badge-purple',
  partially_approved: 'badge-blue',
  rejected: 'badge-red',
  failed: 'badge-red',
  cancelled: 'badge-red',
  withdrawn: 'badge-grey',
  expired: 'badge-grey',
  draft: 'badge-grey',
};

export function statusTone(status: string | null | undefined): string {
  if (!status) return 'badge-grey';
  return TONES[status] ?? 'badge-grey';
}

export function toDateInput(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function addDaysInput(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}
