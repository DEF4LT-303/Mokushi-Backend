# Mokushi MCP server

Lets admins create and edit modules and questions from an AI CLI (Claude Code, etc.).

Endpoint: `POST /api/mcp` (stateless streamable HTTP). Auth: `Authorization: Bearer mk_...`.

## Get a key
1. Log in to the admin panel, open **MCP API Keys**, name the key, choose scopes, and click **Generate key**.
2. Copy it immediately. Only a hash is stored, so it cannot be shown again.
3. Revoke it from the same table at any time. Keys act as their owner and stop working if the owner stops being an ADMIN.

## Connect Claude Code
Keep the key out of git. Put it in an environment variable and reference it:

```bash
export MOKUSHIKEN_API_KEY=mk_...
claude mcp add --transport http mokushiken https://<api-host>/api/mcp \
  --header "Authorization: Bearer ${MOKUSHIKEN_API_KEY}"
```

For a shared `.mcp.json`, use `"Authorization": "Bearer ${MOKUSHIKEN_API_KEY}"` (env expansion), never the literal key.

## Scopes
`modules:read`, `modules:write`, `questions:read`, `questions:write`

## Tools
| Tool | Scope |
| --- | --- |
| `list_modules`, `get_module`, `list_rules` | `modules:read` |
| `list_questions`, `get_question` | `questions:read` |
| `create_module`, `update_module` | `modules:write` |
| `create_question`, `create_questions_bulk` (max 50), `update_question` | `questions:write` |

Notes:
- Content is **live immediately** (the app has no draft status).
- `correctAnswer` must exactly match one of `options`.
- `update_module` does not add quiz configs; use `create_module` or the admin panel for those.
- Every successful write is recorded in `AuditLog` as `mcp.<tool>` with the key id.
- There are no delete tools in v1.

## Database
The `ApiKey` table is defined in `prisma/schema.prisma`. Apply it to your database (for example `npx prisma db push`) before using the endpoints.
