import { Config } from "../config.js";
import { SSHClient } from "../ssh.js";

export async function getStatus(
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
  const baseName = service_name.replace(/-ms$/, "").replace(/-manager$/, "");

  // Run all status checks in parallel
  const [branchResult, buildResult, serviceResult] = await Promise.all([
    // Git branch
    ssh.exec(`cd ${projectPath} && git rev-parse --abbrev-ref HEAD 2>&1`),

    // Last build timestamp (check for dist/ directory)
    ssh.exec(
      `stat -c '%y' ${projectPath}/dist 2>/dev/null || echo "No dist/ found"`
    ),

    // systemctl status
    ssh.exec(
      `systemctl list-units --type=service --all --no-pager --no-legend 2>/dev/null | grep -i "${baseName}" | awk '{print $1}' | head -1`
    ),
  ]);

  const branch =
    branchResult.code === 0 ? branchResult.stdout.trim() : "unknown";
  const lastBuild = buildResult.stdout.trim() || "unknown";

  let systemctlStatus = "";
  const unitName = serviceResult.stdout.trim();

  if (unitName) {
    const statusResult = await ssh.exec(
      `systemctl status ${unitName} --no-pager -l 2>&1 | head -20`
    );
    systemctlStatus = statusResult.stdout.trim();
  } else {
    systemctlStatus = `No systemd unit matching "${baseName}" found.`;
  }

  const lines = [
    `## 📊 Status: \`${service_name}\``,
    ``,
    `**Path:** \`${projectPath}\``,
    ``,
    `### 🌿 Git Branch`,
    `\`${branch}\``,
    ``,
    `### 🏗️ Last Build`,
    `\`${lastBuild}\``,
    ``,
    `### ⚙️ systemctl Status`,
    unitName ? `**Unit:** \`${unitName}\`` : "",
    `\`\`\``,
    systemctlStatus,
    `\`\`\``,
  ].filter((l) => l !== undefined);

  return {
    content: [{ type: "text", text: lines.join("\n") }],
  };
}
