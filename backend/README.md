# What Did I Eat: backend and MCP server

Stores the food log in AWS. Claude reads and writes it through MCP, and the mobile app syncs with it.

```
Claude ── sign-in ──> Cognito
   └──── /mcp ─────> API Gateway ──> Lambda ──> DynamoDB
Mobile app ── /entries ──> (same)
```

| Tool | What it does |
| --- | --- |
| `log_food` | Saves one or more foods for a meal |
| `get_food_log` | Reads a day or a range (up to 92 days), with daily totals |
| `update_food_entry` | Corrects an entry |
| `delete_food_entry` | Deletes an entry |

Only users you create can sign in, and each user sees only their own log.

## Deploy

You need Node 22 or later, the AWS CLI, and AWS credentials. Run everything in this folder.

1. Install, then check the code and the AWS template:

   ```
   npm install
   npm run typecheck
   npm test
   npm run synth
   ```

2. Deploy. The bootstrap command is needed only once per AWS account and region.

   ```
   npx cdk bootstrap
   npm run deploy
   ```

   This prints the outputs used below and writes them to `src/config/aws-outputs.json` for the app. Commit that file and rebuild the app when it changes. Nothing in it is secret.

3. Create your sign-in. Cognito emails you a temporary password.

   ```
   aws cognito-idp admin-create-user --user-pool-id <UserPoolId> --username you@example.com --user-attributes Name=email,Value=you@example.com Name=email_verified,Value=true
   ```

4. Get the client secret. Treat it like a password and don't commit it.

   ```
   aws cognito-idp describe-user-pool-client --user-pool-id <UserPoolId> --client-id <ClaudeClientId> --query UserPoolClient.ClientSecret --output text
   ```

## Connect Claude

1. In Claude, open **Customize > Connectors**, click **+ Add**, then **Add custom connector**.
2. Paste `McpUrl`, including `/mcp`.
3. For sign-in choose **OAuth**, then **Your own OAuth client**. Enter `ClaudeClientId` and the client secret.
4. Click **Connect** and sign in with the email and temporary password from step 3 above.
5. Say: "I had two eggs and toast for breakfast."

## Good to know

- **Time zone:** "today" uses `timeZone` in `cdk.json`. Change it there and deploy again.
- **Deleting the stack keeps your data.** The table and the user pool stay in your account, and the table is also protected against deletion. Remove them by hand if you really want them gone.
- **If Claude can't connect:** look at the function's log group in CloudWatch. `curl -i <McpUrl>` should return a 401 with a `www-authenticate` header.
- **The mobile app** signs in with the same email and password as Claude. Its login is the `AppClient` in `lib/stack.ts`.
