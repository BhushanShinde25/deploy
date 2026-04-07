import * as fs from "fs";
import * as path from "path";
import * as os from "os";

export interface Config {
  ssh: {
    host: string;
    port: number;
    username: string;
    password: string;
  };
  npmToken: string;
  projectsRoot: string;
}

/**
 * Load config from environment variables or a local .env-style JSON file.
 * Priority: ENV VARS > ~/.deploy-mcp/config.json > error
 *
 * Required env vars:
 *   DEPLOY_SSH_HOST, DEPLOY_SSH_PORT, DEPLOY_SSH_USER, DEPLOY_SSH_PASS, DEPLOY_NPM_TOKEN
 */
export function getConfig(): Config {
  // Try JSON config file first as fallback
  const configPath = path.join(os.homedir(), ".deploy-mcp", "config.json");
  let fileConfig: Partial<Config & { ssh: any }> = {};

  if (fs.existsSync(configPath)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    } catch {
      // ignore malformed file, rely on env vars
    }
  }

  const host =
    process.env.DEPLOY_SSH_HOST ?? fileConfig?.ssh?.host ?? "";
  const port = parseInt(
    process.env.DEPLOY_SSH_PORT ?? String(fileConfig?.ssh?.port ?? "7010"),
    10
  );
  const username =
    process.env.DEPLOY_SSH_USER ?? fileConfig?.ssh?.username ?? "";
  const password =
    process.env.DEPLOY_SSH_PASS ?? fileConfig?.ssh?.password ?? "";
  const npmToken =
    process.env.DEPLOY_NPM_TOKEN ?? fileConfig?.npmToken ?? "";
  const projectsRoot =
    process.env.DEPLOY_PROJECTS_ROOT ??
    fileConfig?.projectsRoot ??
    "/var/www/html";

  const missing: string[] = [];
  if (!host) missing.push("DEPLOY_SSH_HOST");
  if (!username) missing.push("DEPLOY_SSH_USER");
  if (!password) missing.push("DEPLOY_SSH_PASS");
  if (!npmToken) missing.push("DEPLOY_NPM_TOKEN");

  if (missing.length > 0) {
    throw new Error(
      `Missing required configuration: ${missing.join(", ")}.\n` +
        `Set these as environment variables or in ~/.deploy-mcp/config.json.\n` +
        `See README.md for setup instructions.`
    );
  }

  return {
    ssh: { host, port, username, password },
    npmToken,
    projectsRoot,
  };
}
