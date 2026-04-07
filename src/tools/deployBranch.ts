import { Config } from "../config.js";
import { SSHClient } from "../ssh.js";
import { detectWorkspace } from "../workspace.js";
import {
  buildManagerPackageChanges,
  buildMsPackageChanges,
  formatProposedChanges,
  ProposedChange,
} from "../packageEditor.js";

interface DeployArgs {
  manager_name?: string;
  ms_name?: string;
  workspace_path?: string;
  review_changes?: boolean;
  confirmed_changes?: {
    managerProposed: ProposedChange;
    msProposed: ProposedChange;
    managerName: string;
    msName: string;
    branch: string;
  };
}

interface StepResult {
  label: string;
  success: boolean;
  detail?: string;
}

export async function deployBranch(config: Config, args: DeployArgs) {
  // ── Phase 0: Resolve names & branch ────────────────────────────────────────
  let managerName = args.manager_name;
  let msName = args.ms_name;
  let branch = "unknown";

  if (args.workspace_path && (!managerName || !msName)) {
    try {
      const ws = detectWorkspace(args.workspace_path);
      managerName = managerName ?? ws.detectedManagerName;
      msName = msName ?? ws.detectedMsName;
      branch = ws.branch;
    } catch (err: any) {
      return {
        content: [
          {
            type: "text",
            text: `❌ Workspace auto-detection failed: ${err.message}`,
          },
        ],
        isError: true,
      };
    }
  }

  if (!managerName || !msName) {
    return {
      content: [
        {
          type: "text",
          text:
            "❌ Could not determine manager_name and ms_name.\n" +
            "Provide them explicitly or pass a workspace_path for auto-detection.",
        },
      ],
      isError: true,
    };
  }

  const ssh = new SSHClient(config);
  const root = config.projectsRoot;
  const managerPath = `${root}/${managerName}`;
  const msPath = `${root}/${msName}`;

  // Utility manager is the shared dependency — infer its name
  const baseName = managerName.replace(/-manager$/, "");
  const utilityManagerName = `utility-manager`;
  const utilityManagerPath = `${root}/${utilityManagerName}`;

  // ── Phase 1: Get current branch from server (if not detected locally) ───────
  if (branch === "unknown") {
    const branchResult = await ssh.exec(
      `cd ${managerPath} && git rev-parse --abbrev-ref HEAD 2>&1`,
    );
    if (branchResult.code === 0) branch = branchResult.stdout.trim();
  }

  // ── Phase 2: Read package.json files from server ────────────────────────────
  const [managerPkgResult, msPkgResult] = await Promise.all([
    ssh.exec(`cat ${managerPath}/package.json`),
    ssh.exec(`cat ${msPath}/package.json`),
  ]);

  if (managerPkgResult.code !== 0) {
    return {
      content: [
        {
          type: "text",
          text: `❌ Could not read ${managerPath}/package.json:\n${managerPkgResult.stderr}`,
        },
      ],
      isError: true,
    };
  }
  if (msPkgResult.code !== 0) {
    return {
      content: [
        {
          type: "text",
          text: `❌ Could not read ${msPath}/package.json:\n${msPkgResult.stderr}`,
        },
      ],
      isError: true,
    };
  }

  // ── Phase 3: Compute proposed package.json changes ──────────────────────────
  let managerProposed: ProposedChange;
  let msProposed: ProposedChange;

  if (args.confirmed_changes) {
    // User already reviewed — use confirmed changes
    managerProposed = args.confirmed_changes.managerProposed;
    msProposed = args.confirmed_changes.msProposed;
    managerName = args.confirmed_changes.managerName;
    msName = args.confirmed_changes.msName;
    branch = args.confirmed_changes.branch;
  } else {
    managerProposed = buildManagerPackageChanges(
      managerPkgResult.stdout,
      managerPath,
      utilityManagerPath,
    );
    msProposed = buildMsPackageChanges(
      msPkgResult.stdout,
      msPath,
      managerName,
      managerPath,
    );
  }

  // ── Phase 4: Review gate ────────────────────────────────────────────────────
  if (args.review_changes && !args.confirmed_changes) {
    const diffText = formatProposedChanges([managerProposed, msProposed]);
    return {
      content: [
        {
          type: "text",
          text:
            `## 🔍 Proposed package.json Changes\n\n` +
            `**Manager:** \`${managerName}\`  |  **MS:** \`${msName}\`  |  **Branch:** \`${branch}\`\n\n` +
            diffText +
            `\n\n---\n` +
            `To **confirm and deploy**, call \`deploy_branch\` again with:\n` +
            `\`\`\`json\n` +
            JSON.stringify(
              {
                manager_name: managerName,
                ms_name: msName,
                review_changes: false,
                confirmed_changes: {
                  managerProposed,
                  msProposed,
                  managerName,
                  msName,
                  branch,
                },
              },
              null,
              2,
            ) +
            `\n\`\`\``,
        },
      ],
    };
  }

  // ── Phase 5: Execute deployment ─────────────────────────────────────────────
  const steps: StepResult[] = [];
  const npmExport = `export NPM_TOKEN='${config.npmToken}'`;

  // Helper to record a step
  async function runStep(label: string, cmd: string): Promise<boolean> {
    const r = await ssh.exec(cmd);
    const success = r.code === 0;
    steps.push({
      label,
      success,
      detail: success ? undefined : r.stderr || r.stdout,
    });
    return success;
  }

  // ── Manager build ────────────────────────────────────────────────────────────
  // Write updated package.json
  const escapedManagerPkg = managerProposed.newContent.replace(/'/g, "'\\''");

  let ok = await runStep(
    "Manager: update package.json",
    `echo '${escapedManagerPkg}' > ${managerPath}/package.json`,
  );

  if (ok) {
    ok = await runStep(
      "Manager: clean node_modules",
      `rm -rf ${managerPath}/node_modules ${managerPath}/package-lock.json`,
    );
  }

  if (ok) {
    ok = await runStep(
      "Manager: npm install",
      `cd ${managerPath} && ${npmExport} && npm install 2>&1`,
    );
  }

  if (ok) {
    ok = await runStep(
      "Manager: npm run build",
      `cd ${managerPath} && ${npmExport} && npm run build 2>&1`,
    );
  }

  // ── MS build ─────────────────────────────────────────────────────────────────
  if (ok) {
    const escapedMsPkg = msProposed.newContent.replace(/'/g, "'\\''");

    ok = await runStep(
      "MS: update package.json",
      `echo '${escapedMsPkg}' > ${msPath}/package.json`,
    );
  }

  if (ok) {
    ok = await runStep(
      "MS: clean node_modules",
      `rm -rf ${msPath}/node_modules ${msPath}/package-lock.json`,
    );
  }

  if (ok) {
    ok = await runStep(
      "MS: npm install",
      `cd ${msPath} && ${npmExport} && npm install 2>&1`,
    );
  }

  if (ok) {
    ok = await runStep(
      "MS: npm run build",
      `cd ${msPath} && ${npmExport} && npm run build 2>&1`,
    );
  }

  // ── systemctl restart ─────────────────────────────────────────────────────────
  let serviceName = "";
  if (ok) {
    // Find the systemd unit that matches the ms name
    const listResult = await ssh.exec(
      `systemctl list-units --type=service --all --no-pager --no-legend 2>/dev/null | grep -i "${baseName}" | awk '{print $1}' | head -1`,
    );
    serviceName = listResult.stdout.trim();

    if (!serviceName) {
      steps.push({
        label: "systemctl: find service",
        success: false,
        detail: `No systemd service matching "${baseName}" found. You may need to restart it manually.`,
      });
      ok = false;
    } else {
      ok = await runStep(
        `systemctl: restart ${serviceName}`,
        `systemctl restart ${serviceName} 2>&1`,
      );
    }
  }

  // ── Summary ───────────────────────────────────────────────────────────────────
  const allOk = steps.every((s) => s.success);
  const statusIcon = allOk ? "✅" : "⚠️";

  const summaryLines = [
    `## ${statusIcon} Deployment Summary`,
    ``,
    `**Project:** \`${baseName}\`  |  **Branch:** \`${branch}\`  |  **Service:** \`${serviceName || "unknown"}\``,
    ``,
    `### Steps`,
  ];

  for (const step of steps) {
    const icon = step.success ? "✅" : "❌";
    summaryLines.push(`${icon} ${step.label}`);
    if (step.detail) {
      summaryLines.push(
        `   > ${step.detail.split("\n").slice(0, 3).join(" | ")}`,
      );
    }
  }

  if (!allOk) {
    summaryLines.push(
      ``,
      `> **Deployment failed.** Fix the error above and retry.`,
    );
  } else {
    summaryLines.push(
      ``,
      `> **Deployment complete.** Service \`${serviceName}\` is running the latest build.`,
    );
  }

  return {
    content: [{ type: "text", text: summaryLines.join("\n") }],
    isError: !allOk,
  };
}
