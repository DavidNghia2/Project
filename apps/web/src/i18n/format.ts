import { getIntlLocale, type Language } from './languages';

/**
 * Formats a numeric quantity using the active UI language's `Intl` locale
 * (never browser-default `.toLocaleString()`).
 */
export function formatNumber(
  value: number,
  language: Language,
  options?: Intl.NumberFormatOptions
): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat(getIntlLocale(language), options).format(safe);
}

/**
 * Formats a monetary amount using the active UI language's number grouping
 * while preserving the business currency (default `VND`).
 */
export function formatCurrency(
  amount: number,
  language: Language,
  currency = 'VND'
): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = new Intl.NumberFormat(getIntlLocale(language), {
    maximumFractionDigits: 0,
  }).format(safe);
  return currency === 'VND' ? `${formatted} ₫` : `${formatted} ${currency}`;
}
