---
"@qala/cli": minor
---

`qala check` now reports scriptc pitfalls (QALA2xx) as warnings without `--fix` too (text and `--json`, new `fixable` field; exit code unchanged). The native rules were re-verified on scriptc 0.4.16/0.4.17: default exports and untyped empty arrays compile now, so QALA204/QALA205 are retired and QALA206 only flags default imports of packages.
