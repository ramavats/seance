# Requirements: séance MCP server

## Introduction
Let any MCP client, Kiro first, consult a dead system while writing its replacement.

## Requirement 1: Tools
1.1 `list_capsules` SHALL return the id, title, diedOn and number of quirks of every capsule under `capsules/`.
1.2 `describe_capsule(id)` SHALL return the inputs, outputs and the full quirks ledger with rulings.
1.3 `ask_the_dead(id, inputs)` SHALL return the oracle's outputs, with dates as ISO strings and errors as codes.
1.4 `compare(id, modulePath, numRuns?, seed?)` SHALL run differential testing and return the report.
1.5 `explain_divergence(id, inputs)` SHALL return, for each differing output, the cell's formula and the values of the cells that formula references, so the agent sees *why* the dead system answered as it did.
1.6 `record_quirk(id, summary, example)` SHALL append a quirk with ruling `undecided`. No tool SHALL set a ruling; only a person does.

## Requirement 2: Behaviour
2.1 WHEN an input name or capsule id is unknown THE SYSTEM SHALL return an error that lists the valid names.
2.2 THE SYSTEM SHALL call no LLM or network service.
2.3 THE SYSTEM SHALL run over stdio and start with `npm run mcp`.
