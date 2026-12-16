# Backend architecture

What Did I Eat's backend stores the food log in AWS and exposes it as an MCP server, so Claude can log, read, correct and delete entries. The code is in `backend/`.

**Status (December 16, 2026):** written and covered by local tests that use stand-ins for AWS. Not deployed yet. The mobile app doesn't use it yet.

## Overview

```mermaid
flowchart LR
  user([User]) -->|speaks or types| claude[Claude]
  claude -->|sign-in| cognito[Cognito user pool]
  claude -->|POST /mcp + access token| api[API Gateway HTTP API]
  api --> fn[Lambda: MCP server]
  fn -->|signing keys| cognito
  fn --> db[(DynamoDB food log)]
  fn --> logs[CloudWatch Logs]
```

One CDK stack, `WhatDidIEat`, creates everything.

| Resource | Settings |
| --- | --- |
| DynamoDB table | On-demand billing, point-in-time recovery, deletion protection. Kept if the stack is deleted |
| Cognito user pool | Sign in with email, no public sign-up, 12-character minimum password. Kept if the stack is deleted |
| Cognito app client for Claude | Authorization code flow with a client secret. Access tokens last 1 hour, refresh tokens 365 days |
| Lambda | Node.js 24, ARM, 512 MB, 15-second timeout |
| API Gateway HTTP API | Sends every path to the Lambda. Limited to 20 requests per second, with bursts of 40 |
| CloudWatch log group | Logs kept for one month |

## Code layout

| File | Responsibility |
| --- | --- |
| `bin/app.ts`, `lib/stack.ts` | CDK app and the AWS resources |
| `src/handler.ts` | Lambda entry point: routing, sign-in discovery, the access check |
| `src/auth.ts` | Verifies Cognito access tokens |
| `src/mcp.ts` | MCP messages (JSON-RPC 2.0) |
| `src/tools.ts` | The four tools: input rules and behavior |
| `src/store.ts` | All DynamoDB access |
| `test/` | Tests, with an in-memory stand-in for DynamoDB |

## HTTP endpoints

| Request | Access | Purpose |
| --- | --- | --- |
| `POST /mcp` | Access token | MCP messages |
| `GET /.well-known/oauth-protected-resource/mcp` | Public | Tells a client where to sign in |
| `GET /.well-known/oauth-authorization-server` | Public | Describes the Cognito sign-in endpoints |

The server is stateless: no sessions and no streaming. It supports MCP versions 2025-11-25, 2025-06-18 and 2025-03-26. A request for the newer 2026-07-28 version gets a 400, which tells the client to fall back.

## Tools

| Tool | Behavior |
| --- | --- |
| `log_food` | Saves 1 to 25 foods for one meal, all or nothing. The date defaults to today in the configured time zone |
| `get_food_log` | Reads up to 92 days, grouped by day with totals. Totals show how many entries have no calories and whether any numbers are estimates |
| `update_food_entry` | Changes only the fields sent. `null` clears an optional field |
| `delete_food_entry` | Permanently deletes one entry |

`log_food` is not safe to repeat: calling it twice saves the food twice.

## Data model

One table, one item per food.

| Key | Attribute | Purpose |
| --- | --- | --- |
| Partition key | `userId` | The Cognito user ID. Keeps each user's log separate |
| Sort key | `entryId` | Random UUID that never changes |
| Local index `byEatenAt` | `eatenAt` | `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, for reading by date |

| Field | Required | Notes |
| --- | --- | --- |
| `date` | Yes | Calendar day in the user's time zone |
| `time` | No | 24-hour `HH:MM`, only if the user gave it |
| `meal` | Yes | `breakfast`, `lunch`, `dinner` or `snack` |
| `food` | Yes | Name, without the quantity |
| `quantity`, `unit` | No | As the user said it |
| `calories`, `proteinGrams`, `carbsGrams`, `fatGrams` | No | For the whole quantity |
| `nutritionEstimated` | No | True when the numbers are a guess |
| `notes` | No | |
| `createdAt`, `updatedAt` | Yes | UTC timestamps, set by the server |

## Sign-in and security

```mermaid
sequenceDiagram
  participant C as Claude
  participant M as MCP server
  participant A as Cognito
  C->>M: POST /mcp without a token
  M-->>C: 401 with the discovery address
  C->>M: Read the two discovery documents
  C->>A: Open the sign-in page
  A-->>C: Authorization code
  C->>A: Exchange code and client secret for tokens
  C->>M: POST /mcp with the access token
  M-->>C: Result
```

Every `/mcp` request must carry an access token that passes all of these checks:

- It is signed by this user pool (RS256) and hasn't expired.
- It is an access token, not an ID token.
- It was issued to a client listed in `ALLOWED_CLIENT_IDS`.
- If it names an audience, the audience is this server's `/mcp` address.

The user ID always comes from the token, never from tool input. Internal errors go to the log, and the caller sees only a general message.

## Design decisions

| Decision | Reason |
| --- | --- |
| OAuth through Cognito, not an API key | Claude's documentation describes fixed keys as a limited beta. It also leaves room for the mobile app to sign in |
| The server publishes its own sign-in metadata | Cognito's metadata doesn't say that it supports PKCE, which MCP clients check |
| A local index, not a global one | Supports consistent reads, so a new entry shows up right away. It can only be created with the table |
| MCP messages handled in this code, not by the MCP SDK | The server needs few message types, and the SDK couldn't be installed where this was written. Moving to the SDK is the simplest way to add MCP 2026-07-28 |
| Missing nutrition stays missing | Zero would make daily totals look complete when they aren't |

## Configuration

| Setting | Where | Default |
| --- | --- | --- |
| Time zone | `timeZone` in `cdk.json` | `America/New_York` |
| Allowed clients | `ALLOWED_CLIENT_IDS` in `lib/stack.ts` | Claude's client only |
| AWS account and region | Your AWS CLI profile | None |

The time zone is one setting for the whole backend, so supporting users in other time zones would need a change.

## Operations

- **Deploy:** see `backend/README.md`.
- **Troubleshoot:** use the Lambda's log group in CloudWatch. `curl -i <McpUrl>` should return a 401 with a `www-authenticate` header.
- **Restore data:** DynamoDB point-in-time recovery restores to a new table. The stack must then be pointed at that table.
- **Not set up:** alarms, a deployment pipeline, a custom domain, and separate development and production stacks.
