# deploy-mcp

An MCP (Model Context Protocol) server that automates SSH-based deployment of your manager + microservice pairs to a dev environment — integrated directly into VS Code via GitHub Copilot / Claude.

---

## Features

| Tool | Description |
|---|---|
| `get_branch` | Returns the current git branch of any service on the dev server |
| `deploy_branch` | Full deployment: edits `package.json` → cleans → installs → builds → restarts service |
| `get_status` | Returns git branch + last build timestamp + `systemctl status` for any service |

- **Auto-detection**: Say "deploy my current branch" — the server reads your open VS Code workspace folder and current git branch automatically.
- **Review gate**: Optionally review proposed `package.json` changes before they are applied.
- **Clean summaries**: No step-by-step log spam — just a clear pass/fail summary at the end.

---

## Requirements

- Node.js 18+
- VS Code with GitHub Copilot or the MCP extension
- SSH access to your dev server (host, port, username, password)
- An NPM registry token

---

## Installation

### 1. Clone & build

```bash
git clone <your-repo>/deploy-mcp
cd deploy-mcp
npm install
npm run build
```

### 2. Configure credentials

**Option A — Environment variables (recommended for security)**

Set these in your shell profile or in `.vscode/mcp.json` (see step 3):

```
DEPLOY_SSH_HOST      = your dev server hostname or IP
DEPLOY_SSH_PORT      = 7010
DEPLOY_SSH_USER      = your SSH username
DEPLOY_SSH_PASS      = your SSH password
DEPLOY_NPM_TOKEN     = your NPM registry token
DEPLOY_PROJECTS_ROOT = /var/www/html   (default)
```

**Option B — Config file**

```bash
mkdir -p ~/.deploy-mcp
cp config.example.json ~/.deploy-mcp/config.json
# Edit ~/.deploy-mcp/config.json with your real values
chmod 600 ~/.deploy-mcp/config.json
```

> ⚠️ **Never commit credentials to git.** `.vscode/mcp.json` and `config.json` are in `.gitignore`.

---

### 3. Register with VS Code

Copy `.vscode/mcp.json` into your project's `.vscode/` folder (or your user-level VS Code settings), then fill in your real credentials:

```json
{
  "servers": {
    "deploy-mcp": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/deploy-mcp/dist/index.js"],
      "env": {
        "DEPLOY_SSH_HOST": "192.168.1.100",
        "DEPLOY_SSH_PORT": "7010",
        "DEPLOY_SSH_USER": "myuser",
        "DEPLOY_SSH_PASS": "mypassword",
        "DEPLOY_NPM_TOKEN": "npm_xxxxxxxxxxxx",
        "DEPLOY_PROJECTS_ROOT": "/var/www/html"
      }
    }
  }
}
```

Reload VS Code (`Ctrl+Shift+P → Developer: Reload Window`). The MCP server will appear in Copilot Chat.

---

## Usage

### Check which branch is deployed

```
What branch is user-profile-manager on?
```
→ Calls `get_branch { service_name: "user-profile-manager" }`

---

### Deploy your current branch (auto-detect)

```
Deploy my current branch
```
→ Calls `deploy_branch { workspace_path: "/path/to/your/open/folder" }`

The server reads:
- The **folder name** to derive `user-profile-manager` and `user-profile-ms`
- The **local git branch** from your workspace

---

### Deploy with review

```
Deploy user-profile, but show me the package.json changes first
```
→ Calls `deploy_branch { manager_name: "user-profile-manager", ms_name: "user-profile-ms", review_changes: true }`

You'll see a diff like:

```
📄 `/var/www/html/user-profile-manager/package.json`:
  • [dependencies] "utility-manager"
      - link:../utility-manager
      + file:/var/www/html/utility-manager/dist
```

Confirm to proceed, or cancel.

---

### Check service status

```
What's the status of user-profile-ms?
```
→ Calls `get_status { service_name: "user-profile-ms" }`

Returns: git branch, last build time, and `systemctl status` output.

---

## Project structure on dev server

```
/var/www/html/
├── utility-manager/          ← shared utility, built first
├── user-profile-manager/     ← manager: depends on utility-manager/dist
│   ├── package.json          ← edited to point to file:../utility-manager/dist
│   └── dist/                 ← build output
└── user-profile-ms/          ← microservice: depends on manager/dist
    ├── package.json          ← edited to point to file:../user-profile-manager/dist
    └── dist/
```

---

## Deployment flow

```
Manager
  1. Edit package.json  → point utility-manager dep to /dist
  2. rm -rf node_modules package-lock.json
  3. export NPM_TOKEN && npm install
  4. npm run build

Microservice
  5. Edit package.json  → point manager dep to /dist
  6. rm -rf node_modules package-lock.json
  7. export NPM_TOKEN && npm install
  8. npm run build

Restart
  9. systemctl list-units | grep <service>
  10. systemctl restart <service>
```

---

## Security notes

- Credentials are passed via **environment variables** — never hardcoded.
- `~/.deploy-mcp/config.json` should be `chmod 600`.
- `.vscode/mcp.json` is in `.gitignore` — do not commit it.
- Consider using SSH key auth (`privateKey` in `config.json`) for production use.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `SSH connection failed` | Check host, port, username, password. Is the server reachable? |
| `Missing required configuration` | Set all env vars or fill in `~/.deploy-mcp/config.json` |
| `No dist/ found` | The project hasn't been built yet — run a deploy first |
| `No systemd unit matching ...` | Your service name may differ — check with `systemctl list-units` on the server |
| `package.json changes: no changes detected` | Dependencies already point to the correct paths — no edit needed |
