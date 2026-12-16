import { defineTool } from "#tools/models.js";
import { WORKSPACE } from "../files/paths.js";
import { checkPath, checkRef, runGit } from "./git.js";

const OK_EMPTY = (text: string, empty: string) => text || empty;

const git_status = defineTool({
  name: "git_status",
  description: "Shows the git status of the workspace: current branch and changed files, in short format. Read-only.",
  parameters: { properties: {} },
  exec: async (_args, { signal }) => OK_EMPTY(await runGit(WORKSPACE, ["status", "--short", "--branch"], signal), "Nessuna modifica"),
});

const git_diff = defineTool({
  name: "git_diff",
  description:
    "Shows a git diff of the workspace. By default the unstaged changes; staged=true for the staged ones; " +
    "base to compare with a commit, branch or range (e.g. \"main\" or \"main..HEAD\"). Optionally limited to one path. Read-only, output is truncated.",
  parameters: {
    properties: {
      staged: { type: "boolean", description: "Show staged changes instead of unstaged ones" },
      base: { type: "string", description: "Commit, branch or range to compare with" },
      path: { type: "string", description: "Limit the diff to this file or folder (inside the workspace)" },
    },
  },
  exec: async ({ staged, base, path }, { signal }) => {
    const args = ["diff", "--no-ext-diff", "--no-textconv", "--no-color"];
    if (staged) args.push("--cached");
    if (base) args.push(checkRef(base));
    if (path) args.push("--", checkPath(WORKSPACE, path));
    return OK_EMPTY(await runGit(WORKSPACE, args, signal), "Nessuna differenza");
  },
});

const MAX_COMMITS = 50;
const git_log = defineTool({
  name: "git_log",
  description:
    "Shows recent commits (hash, date, author, subject), newest first. count defaults to 10 (max 50); " +
    "path limits it to the history of one file or folder (inside the workspace). Read-only.",
  parameters: {
    properties: {
      count: { type: "integer", description: "How many commits (1-50, default 10)" },
      path: { type: "string", description: "Only commits touching this file or folder" },
    },
  },
  exec: async ({ count, path }, { signal }) => {
    const n = Math.min(Math.max(Math.trunc(count ?? 10) || 10, 1), MAX_COMMITS);
    const args = ["log", `-n${n}`, "--no-color", "--date=short", "--format=%h %ad %an %s"];
    if (path) args.push("--", checkPath(WORKSPACE, path));
    return OK_EMPTY(await runGit(WORKSPACE, args, signal), "Nessun commit");
  },
});

export default { git_status, git_diff, git_log };
