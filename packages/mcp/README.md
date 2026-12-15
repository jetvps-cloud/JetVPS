# @jetvps/mcp — JetVPS MCP server

Let Claude, Cursor, Windsurf, Cline and other MCP clients order and manage [JetVPS](https://jetvps.cloud) servers: browse plans and prices, create and pay orders from the balance, check servers, reboot, renew, read the balance and talk to support.

Get an API key in the cabinet → **Settings → API keys** (https://console.jetvps.cloud/app/developers). Give it only the scopes the agent needs.

## Claude Desktop / Cursor (stdio)

```json
{
  "mcpServers": {
    "jetvps": {
      "command": "npx",
      "args": ["-y", "@jetvps/mcp"],
      "env": { "JETVPS_API_KEY": "jv_live_…" }
    }
  }
}
```

## Remote (Streamable HTTP)

Clients that support remote MCP servers can connect directly, without this package:

- URL: `https://api.jetvps.cloud/v1/mcp`
- Header: `Authorization: Bearer jv_live_…`

```bash
claude mcp add --transport http jetvps https://api.jetvps.cloud/v1/mcp --header "Authorization: Bearer $JETVPS_API_KEY"
```

[Try a read-only plan comparison in English or Russian](../../examples/README.md)

## Tools

| Tool | |
|---|---|
| `list_locations`, `list_plans`, `list_os`, `list_software`, `quote` | catalog and exact prices |
| `create_order`, `pay_order`, `get_order`, `get_balance` | orders and payment from the balance |
| `list_servers`, `get_server`, `get_credentials`, `server_action`, `renew_server` | servers: status, root password, power, reinstall, renewal |
| `list_tickets`, `create_ticket`, `reply_ticket` | support |
Destructive actions (reinstall, force stop) require `confirm: true`. Card and SBP payments are made by a person in the cabinet; agents pay only from the balance.

How it works: this package is a thin stdio ↔ HTTPS bridge to `https://api.jetvps.cloud/v1/mcp`; the tools run on our side with your key's permissions. `JETVPS_MCP_URL` overrides the endpoint.

Docs: https://jetvps.cloud/developers/ · Source: https://github.com/jetvps-cloud/jetvps · MIT
