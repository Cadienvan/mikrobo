import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { defineTool } from "#tools/models.js";
import { authorize, denial } from "#permissions.js";
import { WORKSPACE, assertNotUserFolder, isInside, resolvePath, resolveReal } from "./paths.js";
import { USER_DIR } from "../../user-dir.js";
import { withRules } from "../../rules/context.js";
import { RULES_TOOL_NOTE } from "../../rules/rules.js";

const MAX_MATCHES = 100;
const MAX_LINE_CHARS = 240;
const TIMEOUT_MS = 15_000;
const MAX_BUFFER = 5 * 1024 * 1024;

type Found = { code: number; stdout: string; stderr: string };

function run(file: string, args: string[], cwd: string, signal: AbortSignal): Promise<Found> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd, signal, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER }, (err: any, stdout, stderr) => {
      if (!err || typeof err.code === "number") return resolve({ code: err?.code ?? 0, stdout, stderr });
      if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return resolve({ code: 0, stdout, stderr });
      reject(err.killed && !signal.aborted ? new Error("Search took too long: narrow path or glob") : err);
    });
  });
}

// The repository configuration must not be able to run programs or change the output format.
const GIT = ["-c", "core.fsmonitor=false", "-c", "core.quotePath=false"];

// In a separate process with a timeout: a model's regex run here could block all of MIKROBO.
async function search(cwd: string, file: string | undefined, pattern: string, glob: string | undefined, ignoreCase: boolean, signal: AbortSignal): Promise<Found> {
  const flags = ["-nIE", "--color=never", ...(ignoreCase ? ["-i"] : []), "-e", pattern];
  const pathspecs = [file ? `:(literal)${file}` : (glob ?? "."), ":(exclude,glob)**/.env*"];
  const inGit = await run("git", [...GIT, "grep", "--untracked", ...flags, "--", ...pathspecs], cwd, signal).catch((err) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
  if (inGit?.code === 0) return inGit;
  const ignored = inGit?.code === 1 && (await run("git", [...GIT, "check-ignore", "-q", file ?? "."], cwd, signal)).code === 0;
  if (inGit?.code === 1 && !ignored) return inGit;

  const skip = ["--exclude-dir=node_modules", "--exclude-dir=.git", "--exclude=.env*"];
  const found = await run("grep", ["-rH", ...skip, ...(glob ? [`--include=${glob}`] : []), ...flags, "--", file ?? "."], cwd, signal);
  return found.stdout ? { ...found, code: 0 } : found; // an unreadable file must not hide the other results
}

export default defineTool({
  name: "search_files",
  description:
    "Searches text in files, recursively, and returns matching lines as path:line:text. " +
    "pattern is a POSIX extended regular expression (no \\d or \\w: use [0-9], [a-zA-Z_]). " +
    "Files ignored by git, node_modules and binaries are skipped. Use it to find where something is before reading whole files. Outside the workspace the user must approve. " + RULES_TOOL_NOTE,
  parameters: {
    properties: {
      pattern: { type: "string", description: "Text or extended regular expression to find" },
      path: { type: "string", description: "Folder or file to search (default: the workspace root)" },
      glob: { type: "string", description: "Only file names matching this pattern, e.g. *.ts (only with a folder)" },
      ignore_case: { type: "boolean", description: "Ignore upper and lower case (default false)" },
    },
    required: ["pattern"],
  },
  exec: async ({ pattern, path: target = ".", glob, ignore_case = false }, { agentId, signal }) => {
    if (!pattern) throw new Error("Put the text to search for in pattern");
    const root = resolvePath(target);
    await assertNotUserFolder(root);
    const decision = await authorize({ agentId, signal, action: "read", tool: "search_files", path: target });
    if (!decision.allow) return denial(decision);
    const stats = await fs.stat(root).catch(() => {
      throw new Error(`"${target}" does not exist`);
    });
    const [cwd, file] = stats.isDirectory() ? [root, undefined] : [path.dirname(root), path.basename(root)];
    const { code, stdout, stderr } = await search(cwd, file, pattern, glob, ignore_case, signal);
    if (code > 1) throw new Error(stderr.trim() || "Search failed");

    const folder = path.relative(WORKSPACE, cwd);
    // A search from a folder that contains MIKROBO's own folder (the home, say) must not report what is in there.
    const userRoot = await resolveReal(USER_DIR, true);
    const outside = (line: string) => !isInside(userRoot, path.resolve(cwd, line.slice(0, Math.max(line.indexOf(":"), 0))));
    const lines = stdout.split("\n").filter(Boolean).filter(outside).map((line) => (folder ? `${folder}/` : "") + line.replace(/^\.\//, ""));
    if (!lines.length) return withRules(agentId, root, "No results");
    const shown = lines.slice(0, MAX_MATCHES).map((line) => (line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…` : line));
    const result = lines.length > MAX_MATCHES ? `${shown.join("\n")}\n[first ${MAX_MATCHES} results of ${lines.length}: narrow pattern, path or glob]` : shown.join("\n");
    return withRules(agentId, root, result);
  },
});
