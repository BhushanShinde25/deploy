import { Config } from "../config.js";
import { SSHClient } from "../ssh.js";

export async function getBranch(
  config: Config,
  args: { service_name: string }
) {
  const { service_name } = args;

  if (!service_name) {
    return {
      content: [{ type: "text", text: "❌ service_name is required." }],
      isError: true,
    };
  }

  const ssh = new SSHClient(config);
  const projectPath = `${config.projectsRoot}/${service_name}`;

  const result = await ssh.exec(
    `cd ${projectPath} && git rev-parse --abbrev-ref HEAD 2>&1`
  );

  if (result.code !== 0) {
    return {
      content: [
        {
          type: "text",
          text: `❌ Could not get branch for "${service_name}".\n\n${result.stdout || result.stderr}`,
        },
      ],
      isError: true,
    };
  }

  const branch = result.stdout.trim();

  return {
    content: [
      {
        type: "text",
        text: `🌿 **${service_name}** is on branch: \`${branch}\`\n📁 Path: \`${projectPath}\``,
      },
    ],
  };
}
