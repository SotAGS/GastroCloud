export function formatQuantity(value: number | string | null | undefined): string {
  const quantity = Number(value ?? 0);
  if (!Number.isFinite(quantity) || Object.is(quantity, -0)) return '0';

  return new Intl.NumberFormat('es-AR', {
    useGrouping: false,
    maximumFractionDigits: 3,
    minimumFractionDigits: 0,
  }).format(quantity);
}

export function formatQuantityInput(value: number | string | null | undefined): string {
  const quantity = Number(value ?? 0);
  if (!Number.isFinite(quantity) || Object.is(quantity, -0)) return '0';
  return Number(quantity.toFixed(3)).toString();
}

export function formatProductUnit(unit: string | null | undefined): string {
  const normalized = String(unit ?? '').trim().toLowerCase();
  if (['peso', 'gramo', 'gramos', 'g', 'kilogramo', 'kilogramos', 'kg'].includes(normalized)) return 'kg';
  if (['volumen', 'litro', 'litros', 'l', 'mililitro', 'mililitros', 'ml'].includes(normalized)) return 'L';
  if (['unidad', 'unidades', 'u'].includes(normalized)) return 'unidad';
  return String(unit ?? '');
}

/** Cantidades de peso se guardan en kg y las de volumen en L. */
export function formatProductQuantity(value: number | string | null | undefined, unit: string | null | undefined): string {
  const quantity = Number(value ?? 0);
  if (!Number.isFinite(quantity)) return '0';
  const normalized = String(unit ?? '').trim().toLowerCase();
  if (['peso', 'gramo', 'gramos', 'g', 'kilogramo', 'kilogramos', 'kg'].includes(normalized)) {
    return Math.abs(quantity) < 1
      ? `${formatQuantity(quantity * 1000)} gramos`
      : `${formatQuantity(quantity)} kg`;
  }
  if (['volumen', 'litro', 'litros', 'l', 'mililitro', 'mililitros', 'ml'].includes(normalized)) {
    return Math.abs(quantity) < 1
      ? `${formatQuantity(quantity * 1000)} ml`
      : `${formatQuantity(quantity)} L`;
  }
  return `${formatQuantity(quantity)} ${formatProductUnit(unit)}`.trim();
}
