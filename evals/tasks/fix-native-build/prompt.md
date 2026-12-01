This app runs on Bun (`qala dev`), but `qala build` (the native binary) fails. Make the native build succeed.

Do not change the HTTP behaviour: `GET /quotes?cents=<integer ≥ 0>&country=<DE|FR|AZ>` must keep answering, on Bun
and in the native binary, with

```json
{ "country": "DE", "rate": 19, "net": "€10.00", "vat": "€1.90", "gross": "€11.90" }
```

(for `cents=1000&country=DE`; the VAT rates are DE 19, FR 20, AZ 18), and invalid query values must keep giving 422.
