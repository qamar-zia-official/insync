export function formatMoney(
  amountCents: number,
  currency: string,
): string {
  const fractionDigits = currency === "JPY" ? 0 : 2;
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(amountCents / 100);
  } catch {
    return `${(amountCents / 100).toFixed(fractionDigits)} ${currency}`;
  }
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}
