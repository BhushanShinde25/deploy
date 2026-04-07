#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { getConfig } from "./config.js";
import { getBranch } from "./tools/getBranch.js";
import { deployBranch } from "./tools/deployBranch.js";
import { getStatus } from "./tools/getStatus.js";

const server = new Server(
  { name: "deploy-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } },
);

const tools: Tool[] = [
  {
    name: "get_branch",
    description:
      "SSH into the dev server and return the currently checked-out git branch for a given service (e.g. user-profile-manager or user-profile-ms).",
    inputSchema: {
      type: "object",
      properties: {
        service_name: {
          type: "string",
          description:
            "The name of the service directory under /var/www/html (e.g. 'user-profile-manager')",
        },
      },
      required: ["service_name"],
    },
  },
  {
    name: "deploy_branch",
    description:
      "Deploy a manager + microservice pair on the dev server over SSH. Runs the full build chain (package.json edit, npm install, npm run build) and restarts the systemd service. If workspace_path is provided, auto-detects project name and branch.",
    inputSchema: {
      type: "object",
      properties: {
        manager_name: {
          type: "string",
          description:
            "Name of the manager service directory (e.g. 'user-profile-manager'). Optional if workspace_path is given.",
        },
        ms_name: {
          type: "string",
          description:
            "Name of the microservice directory (e.g. 'user-profile-ms'). Optional if workspace_path is given.",
        },
        workspace_path: {
          type: "string",
          description:
            "Absolute local path to the VS Code workspace folder. Used for auto-detection of project name and current git branch.",
        },
        review_changes: {
          type: "boolean",
          description:
            "If true, return proposed package.json changes for review before applying. Default: false (apply directly).",
          default: false,
        },
        confirmed_changes: {
          type: "object",
          description:
            "Pass the previously returned proposed_changes object here to confirm and proceed after a review.",
        },
      },
      required: [],
    },
  },
  {
    name: "get_status",
    description:
      "Return current status of a service on the dev server: git branch, last build timestamp, and systemctl status.",
    inputSchema: {
      type: "object",
      properties: {
        service_name: {
          type: "string",
          description:
            "The name of the service directory under /var/www/html (e.g. 'user-profile-ms')",
        },
      },
      required: ["service_name"],
    },
  },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const config = getConfig();

  try {
    switch (name) {
      case "get_branch":
        return await getBranch(config, args as { service_name: string });

      case "deploy_branch":
        return await deployBranch(config, args as any);

      case "get_status":
        return await getStatus(config, args as { service_name: string });

      default:
        return {
          content: [{ type: "text", text: `Unknown tool: ${name}` }],
          isError: true,
        };
    }
  } catch (err: any) {
    return {
      content: [{ type: "text", text: `Error: ${err.message}` }],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("deploy-mcp server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
