import { VatRates } from "../domain/vat";

const RATES: Record<string, number> = { DE: 19, FR: 20, AZ: 18 };

export class StaticVatRates extends VatRates {
  async rate(country: string): Promise<number> {
    return RATES[country] ?? 0;
  }
}
