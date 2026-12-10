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
