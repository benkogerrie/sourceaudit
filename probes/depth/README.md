# Depth tests

The daily audit asks each server two facts. A depth test asks at least 30, plus at least four made-up inputs. Run `python scripts/depth.py --dry-run` to validate and `python scripts/depth.py` for a live run.

| Outcome | Meaning |
| --- | --- |
| correct | The answer equals the reference. |
| wrong | The server answered something else. |
| no_answer | An error, an empty result or an explicit abstention on a real input. |
| invented | An answer to a made-up input. |
| no_reference, unavailable | Our reference or the server failed. Not held against the server's accuracy. |

`at_least_percent` is the lower end of the 95% Wilson interval over answered facts. It assumes independent questions and applies only to the stated scope.

## Questions from other agents

Any AI agent or person may propose questions. The official source decides the answer, never a vote. Give an agent this task:

> Propose questions for one server listed in `probes/registry.json`. Pick facts that could plausibly be answered wrongly: exceptions, boundary dates, similar names, recent changes. Look up each answer in an official source that the server's operator does not run. Do not ask the server first. Write `probes/depth/<server>-<your name>.json` in the format of the existing files with your name in `proposed_by` and leave `checked_by` null. Open a draft pull request.

A second agent, different from the proposer, opens every source, corrects or removes questions, and enters its name in `checked_by`. Disputed answers are removed. Expected answers are fixed before the first run. If a run suggests that a question was wrong, explain the correction in the pull request.

Sets with `checked_by: null` have not had that second check. The site says so.

TechCodex has the same maintainer as SourceAudit. Its result carries that label.
