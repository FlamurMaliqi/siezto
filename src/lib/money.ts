// "420", "420.5" or "420,50" → cents. No thousands separators.
export function parseAmountToCents(input: string): number | null {
  return parseHundredths(input, 7);
}

// "8.5" → 850 basis points.
export function parsePercentToBps(input: string): number | null {
  return parseHundredths(input, 3);
}

function parseHundredths(input: string, maxWholeDigits: number): number | null {
  const match = new RegExp(`^(\\d{1,${maxWholeDigits}})(?:[.,](\\d{1,2}))?$`).exec(input.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

export function formatCents(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(cents / 100);
}

export function formatBps(bps: number): string {
  return `${bps / 100}%`;
}
