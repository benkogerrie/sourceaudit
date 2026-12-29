# Trial closed: package safety servers

Question: do servers that check npm and PyPI packages miss vulnerabilities that the registries list themselves?

**Result of 29 December 2026: no miss found, so the trial stopped, as fixed beforehand in `probes/packages/set.json`.**

| Server | Vulnerable versions recognised | Clean versions without a false alarm |
|---|---|---|
| NPMscan (npmscan.io) | 20 of 20 | 10 of 10 |
| DepScout | 20 of 20 | 10 of 10 |
| Package Health Check | 20 of 20 | 5 of 5 |
| Gapdoor | 10 of 10 | not tested |
| NPMScan (npmscan.com) | 10 of 10 | 5 of 5 |

Read by hand after the test (Claude):

- Unanswered questions are left out: Package Health Check and Gapdoor reached a request limit, and npmscan.com returned errors for PyPI.
- For versions with many vulnerabilities, three servers name only the first 15 or 25. They do report a higher total, so this is not counted as a miss.
- Package Health Check reports a higher total than the registry for two PyPI versions (72 against 44, and 63 against 43), probably because it counts one vulnerability under several identifiers.
- Fetter was not tested. It takes name and version in one field, which our script did not support. This says nothing about Fetter.

Limits: 30 versions of popular packages, one moment, no repeat. This is not a certification.

Raw answers: `2026-12-29T202711.json`. Its "provisional" note was written before the reading above.
