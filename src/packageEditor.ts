/**
 * Utilities for reading and editing package.json on the remote server.
 *
 * The deploy workflow requires two edits:
 * 1. Manager's package.json: replace npm-linked path with the utility-manager's built path
 * 2. MS's package.json: replace the manager dependency with the manager's built dist path
 */

export interface PackageJsonChange {
  dependencyKey: string;
  oldValue: string;
  newValue: string;
  section: "dependencies" | "devDependencies" | "peerDependencies";
}

export interface ProposedChange {
  filePath: string;
  changes: PackageJsonChange[];
  newContent: string;
}

/**
 * Build the proposed package.json edits for the manager.
 * Replaces the utility-manager dependency path with a local file: path pointing to the built dist.
 */
export function buildManagerPackageChanges(
  packageJsonRaw: string,
  managerPath: string,
  utilityManagerPath: string
): ProposedChange {
  const pkg = JSON.parse(packageJsonRaw);
  const changes: PackageJsonChange[] = [];

  // Find any dependency that looks like it should point to the utility manager
  for (const section of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
  ] as const) {
    if (!pkg[section]) continue;
    for (const [key, val] of Object.entries(pkg[section] as Record<string, string>)) {
      // Heuristic: if the value is a "link:" or "file:" path, or points to utility-manager
      if (
        typeof val === "string" &&
        (val.startsWith("link:") ||
          val.startsWith("file:") ||
          val.includes("utility-manager") ||
          val.includes("npm link"))
      ) {
        const newValue = `file:${utilityManagerPath}/dist`;
        changes.push({
          dependencyKey: key,
          oldValue: val,
          newValue,
          section,
        });
        pkg[section][key] = newValue;
      }
    }
  }

  return {
    filePath: `${managerPath}/package.json`,
    changes,
    newContent: JSON.stringify(pkg, null, 2),
  };
}

/**
 * Build the proposed package.json edits for the MS.
 * Replaces the manager dependency with a local file: path pointing to the manager's built dist.
 */
export function buildMsPackageChanges(
  packageJsonRaw: string,
  msPath: string,
  managerName: string,
  managerPath: string
): ProposedChange {
  const pkg = JSON.parse(packageJsonRaw);
  const changes: PackageJsonChange[] = [];

  for (const section of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
  ] as const) {
    if (!pkg[section]) continue;
    for (const [key, val] of Object.entries(pkg[section] as Record<string, string>)) {
      // Match the manager package by name key or by existing file/link path
      if (
        key === managerName ||
        key.endsWith("-manager") ||
        (typeof val === "string" &&
          (val.startsWith("link:") ||
            val.startsWith("file:") ||
            val.includes(managerName)))
      ) {
        const newValue = `file:${managerPath}/dist`;
        changes.push({
          dependencyKey: key,
          oldValue: val as string,
          newValue,
          section,
        });
        pkg[section][key] = newValue;
      }
    }
  }

  return {
    filePath: `${msPath}/package.json`,
    changes,
    newContent: JSON.stringify(pkg, null, 2),
  };
}

/**
 * Format a ProposedChange into a human-readable diff string.
 */
export function formatProposedChanges(proposed: ProposedChange[]): string {
  if (proposed.every((p) => p.changes.length === 0)) {
    return "ℹ️  No package.json changes detected — dependencies already point to the correct paths.";
  }

  return proposed
    .map((p) => {
      if (p.changes.length === 0) {
        return `📄 \`${p.filePath}\`: no changes needed.`;
      }
      const diffs = p.changes
        .map(
          (c) =>
            `  • [${c.section}] "${c.dependencyKey}"\n` +
            `      - ${c.oldValue}\n` +
            `      + ${c.newValue}`
        )
        .join("\n");
      return `📄 \`${p.filePath}\`:\n${diffs}`;
    })
    .join("\n\n");
}
