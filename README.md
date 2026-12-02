# CyberShield MCP Server

Security audit tools for small business websites — a working [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server for [CyberShield](https://getshieldcheck.com/), the written 7-layer cybersecurity audit for US small businesses.

This is the stdio/npm distribution of the CyberShield tool surface. It is modeled on the existing live MCP implementation for getshieldcheck.com (the AgentCheck Streamable HTTP endpoint and its shared JSON-RPC engine): the same wire behavior — `initialize` / `ping` / `tools/list` / `tools/call`, unknown tools rejected with JSON-RPC error `-32602` (`Unknown tool: <name>`), and notifications acknowledged without a response — over stdio (newline-delimited JSON-RPC 2.0) instead of HTTPS, with zero runtime dependencies (Node.js ≥ 18 built-ins only).

## Tools

| Tool | What it does |
| --- | --- |
| `cybershield_get_product_card` | Returns the authoritative CyberShield Product Card JSON (7-layer audit, prices, free tools, honest limits, refund terms). Quote prices only from this card. |
| `cybershield_get_qa` | Returns the CyberShield Q&A JSON (20 verified answers: pricing, the seven layers, no-password audit flow, CyberShield vs AgentCheck, refunds). |
| `cybershield_get_llms_txt` | Returns the getshieldcheck.com `llms.txt` summary (key pages, pricing, agent-discovery links). |
| `cybershield_check_website_headers` | Fetches a public URL and reports which common security headers are present or missing (HSTS, CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy). A quick public-signal check — not the full audit. |
| `fortuna_list_products` | Returns the Fortuna Discovery registry of all registered products, each with its own Product Card and Q&A links. |

All tools are read-only (`readOnlyHint: true`, `idempotentHint: true`). No tool accepts, stores, or returns passwords, questionnaire answers, payment details, or any private information. Purchases happen on getshieldcheck.com, never through these tools. The audit is not a certification, insurance policy, or legal compliance opinion, and no service can guarantee a business will never be breached.

## Install & run

```bash
npx -y @skillquesters-web/cybershield-mcp
```

Or from a clone of this repository:

```bash
node src/index.js
```

The server speaks MCP over stdin/stdout: send one JSON-RPC 2.0 message per line, read one response per line. Diagnostics never go to stdout (stdout is reserved for protocol messages).

## MCP client configuration

Claude Desktop / generic MCP client (`mcpServers`):

```json
{
  "mcpServers": {
    "cybershield": {
      "command": "npx",
      "args": ["-y", "@skillquesters-web/cybershield-mcp"]
    }
  }
}
```

From a local checkout, replace the command/args with:

```json
{
  "mcpServers": {
    "cybershield": {
      "command": "node",
      "args": ["/path/to/cybershield-mcp/src/index.js"]
    }
  }
}
```

## Quick handshake check

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"smoke","version":"1.0.0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized","params":{}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' \
  | node src/index.js
```

You should see an `initialize` result naming `cybershield-mcp` version `1.0.0`, no reply to the notification, and a `tools/list` result with the five tools above.

## Development

```bash
node --check src/index.js   # syntax check
npm test                    # syntax check + stdio handshake test (spawns the server)
```

## Registry & package identity

- MCP Registry name: `io.github.skillquesters-web/cybershield` (see `server.json`, per the official MCP Registry schema; `package.json` carries the matching `mcpName` field)
- npm package: `@skillquesters-web/cybershield-mcp` version `1.0.0`, stdio transport
- Source: https://github.com/skillquesters-web/cybershield-mcp

Publishing (GitHub push, `npm publish`, registry submission) is done by the maintainer — this repository is the ready-to-publish source.

## License

MIT
