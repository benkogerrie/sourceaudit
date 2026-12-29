# Working agreements for every agent

Several agents work here, started from separate chats. `control/board.json` is the shared state, shown to the owner at `/beheer`. Chats are not a record.

1. Before starting, read `control/board.json` and the open pull requests. If someone is already on it, build on that work or stop.
2. One task, one branch, one pull request. Prefix the branch with your name: `claude/`, `codex/` or `cursor/`.
3. In the same pull request, update your task on the board: `state` (`live`, `bezig`, `wacht` or `klaar`), `who`, `next`, `link` and the `updated` date. Write in plain Dutch, for a reader who does not program.
4. The owner decides what goes live. Do not merge without his explicit approval.
5. This repository is public. Never add keys, private mail, names of people who declined, or anything else not meant for everyone.
6. The official source decides whether an answer is right, never a model or a majority of models.
7. Only `scripts/agent.py` may make paid model calls. It enforces the switches and the monthly limit in `control/agent.json`.
8. A question list is used on a server only after an agent other than the question model has read every question next to the law. Record that in `data/agent/reviews/<run file>`: `reviewed_by`, `run_sha256` and `removed` (input and reason). Then run `python scripts/agent.py index`. The automatic reviewer (`scripts/review.py`) may do this only with a model and instructions that passed the exam in `data/agent/exam.json`. Do not lower the pass mark after seeing a result.
