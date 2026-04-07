import * as fs from "fs";
import * as path from "path";
import { execSync } from "child_process";

export interface WorkspaceInfo {
  projectName: string;
  branch: string;
  detectedManagerName: string;
  detectedMsName: string;
}

/**
 * Auto-detect project name and current git branch from a local workspace path.
 * The project name is derived from the folder name, stripping any "-ms" or "-manager" suffix
 * to find the base service name, then reconstructing both the manager and MS names.
 */
export function detectWorkspace(workspacePath: string): WorkspaceInfo {
  if (!fs.existsSync(workspacePath)) {
    throw new Error(`Workspace path does not exist: ${workspacePath}`);
  }

  // Get git branch from local workspace
  let branch: string;
  try {
    branch = execSync("git rev-parse --abbrev-ref HEAD", {
      cwd: workspacePath,
      encoding: "utf-8",
      timeout: 5000,
    }).trim();
  } catch {
    throw new Error(
      `Could not read git branch from workspace at "${workspacePath}". Is this a git repo?`
    );
  }

  // Derive project name from folder name
  const folderName = path.basename(workspacePath);
  let baseName = folderName
    .replace(/-manager$/, "")
    .replace(/-ms$/, "");

  return {
    projectName: baseName,
    branch,
    detectedManagerName: `${baseName}-manager`,
    detectedMsName: `${baseName}-ms`,
  };
}

/**
 * Parse package.json at the given path and return it as an object.
 */
export function readRemotePackageJson(raw: string): Record<string, any> {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Failed to parse package.json from server.");
  }
}
