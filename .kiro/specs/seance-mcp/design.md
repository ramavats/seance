# Design: séance MCP server

- `src/mcp/server.ts`: `McpServer` from `@modelcontextprotocol/sdk/server/mcp.js` with `StdioServerTransport`. Tool input schemas are written in zod.
- Oracles are cached per capsule id. The cache is rebuilt when capsule.json or the workbook changes on disk (check mtime).
- `explain_divergence` uses HyperFormula's `getCellFormula` and `getCellPrecedents`, one level deep.
- Workspace config is `.kiro/settings/mcp.json`, shipped with `"disabled": true`. Flip it once task 1 works.
- `autoApprove` covers only the read tools: list, describe, ask, explain. `compare` and `record_quirk` still ask first.
