# Registry v1

Install Python 3.12 with requests and jsonschema. Run `python scripts/pilot.py --dry-run` for offline validation or omit the flag for a live run. Run `python -m unittest discover -s scripts` for week-boundary and schema tests.

Each full audit has two equally weighted facts and one separate unknown. The anchor stays fixed. A Monday-based UTC week counter plus a per-key offset cycles through distinct inputs. Rotation is predictable and discourages memorizing one answer, without preventing an operator from inspecting the public pool.

Review the official source in each fact before updating expectations. Documentation searches test retrieval of a specific path from the publisher’s llms.txt by title. They measure retrieval, not semantic correctness. Dynamic checks use npm, NBP, World Bank and NY DOS data at run time. The nine discovery-only URLs get no score. Configuration membership does not establish current availability. The frozen pilot uses the older call set.
