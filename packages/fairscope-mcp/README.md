# Fairscope MCP server

Gives Claude Code, Claude Desktop, Cursor and other MCP clients Fairscope's scope, contract and negotiation checks as tools. They are the same reads the three sites share, so the answers and fingerprints match the sites'.

It needs Node.js 22+ and this repository. There is nothing to install, and no API key.

## Add it to a client

**Claude Code.** Run this from the root of the repository:

```bash
claude mcp add fairscope -- node "$PWD/packages/fairscope-mcp/server.js"
```

**Claude Desktop, Cursor and others** take a JSON entry. Use the full path to your copy:

```json
{
  "mcpServers": {
    "fairscope": {
      "command": "node",
      "args": ["/full/path/to/packages/fairscope-mcp/server.js"]
    }
  }
}
```

Then ask, for example: *"Use Fairscope to check this brief. The client offers $3,000."*

## Tools

| Tool | What it answers |
|---|---|
| `estimate_scope` | What is a fair fee for this brief, and is the budget enough? |
| `scan_contract` | Which clauses are risky, and what should they say? |
| `draft_counter_proposal` | What do I send back to the client? |
| `evaluate_offer` | Is this offer fair to both sides? |
| `compare_offers` | Which of two offers is closer to fair, and where do they settle? |
| `next_offer` | What should my side offer next? |
| `diff_scope` | Is this new request extra work, and what does it cost? |
| `verify_sow` | Was this sealed SOW edited? |
| `replay_result` | Does this result reproduce? |
| `get_rate_tiers` | What are the rates and hours behind the numbers? |
| `get_clause_catalog` | Which clauses does the scan look for? |

All of them only read. Editing the page and locking a SOW stay on Scope Desk, where the visitor confirms them.

An argument that is misspelled or has the wrong type is refused with the reason, so an assistant can fix it and call again.

## Privacy

- **The server** runs on your machine. It opens no port, makes no network request, writes no file and logs nothing.
- **Your assistant** is separate. Text you give it, including contracts and your `limitUsd`, goes to whichever AI model it uses, under that provider's terms. Leave out names, emails and other personal details.

A hosted version would receive that text on a server, so it needs its own privacy review first: HTTPS, rate limits, no stored content, an audit log without content, and no `next_offer`.

## Files

- `server.js` carries messages over stdin and stdout.
- `protocol.js` answers MCP messages: version 2026-07-28, and 2024-11-05 to 2025-11-25.
- `tools.js` turns the sites' shared actions into tools.
- `check-arguments.js` checks arguments against each tool's schema.

`tests/mcp-server.test.mjs` tests these parts. `tests/mcp-fixtures.test.mjs` sends the shared test data through the running server, plays whole deals, and checks the privacy promises above. `docs/TEST_SCRIPTS.md`, script 19, has the checks to do by hand in a client.
