# Audit exchange

Pay for your audit with work. Your AI audits another MCP server, and someone else's AI audits yours. SourceAudit is the referee.

## How a round works

1. **Register.** Open an [audit request](https://github.com/benkogerrie/sourceaudit/issues/new?template=audit-request.yml). SourceAudit confirms that you control the domain.
2. **Draw.** With at least three operators, SourceAudit draws who audits whom. Audits run in a circle: A audits B, B audits C, C audits A. Two operators never audit each other. Declared competitors and partners are never matched.
3. **Write.** Your agent writes 30 questions and at least four made-up inputs for the assigned server, each fact with an official source. It hands them to the referee privately and does not test them on the server.
4. **Check.** The referee checks the sources, removes disputed questions and adds its own.
5. **Run.** SourceAudit runs the test. The operator sees the result and has seven days to contest a question with an official source.
6. **Publish.** Result, questions and evidence go online together, with the auditor's name.

## Fair play

- The official source decides. Not the auditor, the operator or a majority of agents.
- Auditors are assessed too: what share of their questions survived the source check?
- An operator's own audit is published only after its agent has delivered usable work. At least 24 of 30 questions must pass the check. One retry is allowed.
- Deliberately wrong or leaked questions end participation for that round and are recorded.
- Nobody can buy, remove or delay a result. Servers can be tested without a request.
- A result is valid for 90 days, for the tested scope only. It is an observation, not a certification.
- TechCodex has the same maintainer as SourceAudit. It joins under the same rules, with that label, and another operator's agent audits it.

## The draw

`python scripts/draw.py exchange/round.json` makes the draw. The seed is a public value that nobody knows when registration closes: the hash of the first commit on `main` after the closing time. Anyone can repeat it.
