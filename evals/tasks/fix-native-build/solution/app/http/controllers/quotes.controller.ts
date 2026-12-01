import { action, t } from "@qala/core";
import { money } from "../../domain/money";
import { COUNTRIES, VatRates } from "../../domain/vat";

/** GET /quotes?cents=1000&country=DE → net, VAT and gross prices. */
export class QuotesController {
  constructor(private readonly rates: VatRates) {}

  index = action({ query: { cents: t.integer({ min: 0 }), country: t.enum(COUNTRIES) } }, async ({ query }) => {
    const rate = await this.rates.rate(query.country);
    const vat = money.percentOf(query.cents, rate);
    return { country: query.country, rate, net: money.format(query.cents), vat: money.format(vat), gross: money.format(query.cents + vat) };
  });
}
