import { Op } from 'sequelize';

export interface DateRangeFilter {
  from: string;
  to: string;
  startAt: Date | null;
  endExclusive: Date | null;
  error: string | null;
  active: boolean;
}

const isCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const argentinaStartOfDay = (date: string): Date => new Date(`${date}T00:00:00.000-03:00`);

const nextCalendarDate = (date: string): string => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
};

export const parseDateRange = (fromValue: unknown, toValue: unknown): DateRangeFilter => {
  const from = typeof fromValue === 'string' ? fromValue.trim() : '';
  const to = typeof toValue === 'string' ? toValue.trim() : '';
  const invalidType = (fromValue != null && typeof fromValue !== 'string') || (toValue != null && typeof toValue !== 'string');
  const invalid = invalidType || (from !== '' && !isCalendarDate(from)) || (to !== '' && !isCalendarDate(to));
  const reversed = !invalid && from !== '' && to !== '' && from > to;
  const error = invalid
    ? 'Usa fechas válidas para completar el rango.'
    : reversed
      ? 'La fecha “Desde” no puede ser posterior a “Hasta”.'
      : null;
  const validFrom = !error && from ? from : '';
  const validTo = !error && to ? to : '';

  return {
    from: validFrom,
    to: validTo,
    startAt: validFrom ? argentinaStartOfDay(validFrom) : null,
    endExclusive: validTo ? argentinaStartOfDay(nextCalendarDate(validTo)) : null,
    error,
    active: Boolean(validFrom || validTo),
  };
};

export const timestampDateWhere = (range: DateRangeFilter, field: string): Record<string, unknown> => {
  if (!range.active || range.error) return {};
  const bounds: Record<symbol, Date> = {};
  if (range.startAt) bounds[Op.gte] = range.startAt;
  if (range.endExclusive) bounds[Op.lt] = range.endExclusive;
  return { [field]: bounds };
};

export const dateOnlyDateWhere = (range: DateRangeFilter, field: string): Record<string, unknown> => {
  if (!range.active || range.error) return {};
  const bounds: Record<symbol, string> = {};
  if (range.from) bounds[Op.gte] = range.from;
  if (range.to) bounds[Op.lte] = range.to;
  return { [field]: bounds };
};

export const dateRangeQueryString = (range: DateRangeFilter): string => {
  const params = new URLSearchParams();
  if (range.from) params.set('from', range.from);
  if (range.to) params.set('to', range.to);
  return params.toString();
};
