import { VatRates } from "../domain/vat";

const RATES: Record<string, number> = { DE: 19, FR: 20, AZ: 18 };

export class StaticVatRates extends VatRates {
  // Not `async`: scriptc cannot compile an async override of an abstract method yet.
  rate(country: string): Promise<number> {
    return Promise.resolve(RATES[country] ?? 0);
  }
}
