/** VAT rates per country, in percent. Implemented in app/infrastructure. */
export abstract class VatRates {
  abstract rate(country: string): Promise<number>;
}

export const COUNTRIES = ["DE", "FR", "AZ"] as const;
