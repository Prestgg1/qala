/** Money formatting helpers. A class: scriptc supports default parameters on class methods, not on object literals. */
export class Money {
  format(cents: number, symbol = "€"): string {
    const sign = cents < 0 ? "-" : "";
    const abs = Math.abs(cents);
    return `${sign}${symbol}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  }

  percentOf(cents: number, percent: number): number {
    return Math.round((cents * percent) / 100);
  }
}

export const money = new Money();
