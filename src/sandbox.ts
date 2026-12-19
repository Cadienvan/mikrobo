import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { isNetworkOn } from "./network.js";
import { WORKSPACE } from "./tools/files/paths.js";
import { USER_DIR } from "./user-dir.js";

const TIMEOUT_MS = 60_000;
const MAX_OUTPUT_CHARS = 20_000;
const MAX_BUFFER_CHARS = 5 * 1024 * 1024;
const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
const UNSAFE_NO_SANDBOX = process.env.RUN_CODE_UNSAFE === "1";

// Credential folders, shell histories and browser data under $HOME: never read.
const SECRET_PATHS = [
  ".ssh", ".aws", ".gnupg", ".azure", ".kube", ".docker", ".claude",
  ".config/gcloud", ".config/gh", ".npmrc", ".netrc", ".pypirc", ".git-credentials",
  ".zsh_history", ".bash_history",
  "Library/Keychains", "Library/Cookies", "Library/Safari", "Library/Messages", "Library/Mail",
  "Library/Application Support/Google/Chrome", "Library/Application Support/Firefox",
];

// Mach services that allow escaping the sandbox (opening apps, Apple Events) or reading the clipboard and keychain.
const DENIED_SERVICES = [
  "com.apple.coreservices.launchservicesd",
  "com.apple.coreservices.appleevents",
  "com.apple.lsd.mapdb",
  "com.apple.lsd.modifydb",
  "com.apple.pasteboard.1",
  "com.apple.SecurityServer",
];

// Seatbelt (macOS), later rules win: writes only in workspace, temp and npm cache
// (except .git/hooks and .git/config); no reading of credentials and .env; signals only to its own processes.
// The .git entry itself is not writable either: otherwise a command could rename .git, put a ".git" file
// pointing to the renamed folder and edit its config, which no rule covers, and git outside the sandbox
// would run what that config names. Writing inside .git (objects, refs, index) stays allowed.
export function profile(network: boolean): string {
  const secrets = SECRET_PATHS.map((p) => `(subpath (string-append (param "HOME") "/${p}"))`).join("\n  ");
  const services = DENIED_SERVICES.map((s) => `(global-name "${s}")`).join("\n  ");
  return `
(version 1)
(allow default)
(deny file-write*)
(allow file-write*
  (subpath (param "WORKSPACE"))
  (subpath (param "TMP"))
  (subpath (param "NPM_CACHE"))
  (literal "/dev/null")
  (literal "/dev/dtracehelper"))
(deny file-write*
  (literal (string-append (param "WORKSPACE") "/.git"))
  (subpath (string-append (param "WORKSPACE") "/.git/hooks"))
  (literal (string-append (param "WORKSPACE") "/.git/config")))
(deny file-read*
  ${secrets}
  (regex #"/\\.env($|\\.)"))
(deny file-read* file-write*
  (subpath (param "USER_DIR")))
(deny mach-lookup
  ${services})
(deny signal (target others))
(allow signal (target self))
(allow signal (target pgrp))
${network ? "" : "(deny network*)"}
`;
}

const sandboxAvailable = async (): Promise<boolean> =>
  process.platform === "darwin" && (await fs.access(SANDBOX_EXEC).then(() => true, () => false));

// Leaving the sandbox only makes sense where there is one: elsewhere execution is disabled, and stays so.
export async function assertCanLeaveSandbox(): Promise<void> {
  if (!(await sandboxAvailable())) throw new Error("There is no sandbox on this system, so there is nothing to leave: execution is disabled");
}

export async function sandboxed(file: string, argv: string[]): Promise<{ file: string; argv: string[] }> {
  if (!(await sandboxAvailable())) {
    if (UNSAFE_NO_SANDBOX) return { file, argv };
    throw new Error("Sandbox not available on this system: execution disabled (RUN_CODE_UNSAFE=1 to force it)");
  }

  const params = {
    WORKSPACE: await fs.realpath(WORKSPACE),
    TMP: await fs.realpath(os.tmpdir()),
    NPM_CACHE: path.join(os.homedir(), ".npm"),
    HOME: os.homedir(),
    USER_DIR: await fs.realpath(USER_DIR).catch(() => USER_DIR), // API keys and history: not for commands either
  };
  const defines = Object.entries(params).flatMap(([key, value]) => ["-D", `${key}=${value}`]);
  return { file: SANDBOX_EXEC, argv: [...defines, "-p", profile(isNetworkOn()), file, ...argv] };
}

// Minimal environment: no API key or token from the parent process reaches the command.
function cleanEnv(): NodeJS.ProcessEnv {
  const keep = ["PATH", "HOME", "TMPDIR", "LANG", "USER", "LOGNAME"];
  return { ...Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]])), TERM: "dumb" };
}

// Keep the tail: errors are at the end of the output.
function tail(text: string): string {
  return text.length > MAX_OUTPUT_CHARS ? `[...truncated...]\n${text.slice(-MAX_OUTPUT_CHARS)}` : text;
}

function append(buffer: string, chunk: Buffer): string {
  const next = buffer + chunk.toString("utf-8");
  return next.length > MAX_BUFFER_CHARS ? next.slice(-MAX_BUFFER_CHARS) : next;
}

const SANDBOX_DENIAL = /Operation not permitted/i;

// Seatbelt denials surface as EPERM: the model cannot tell them from other failures, so it is told what to try.
export const sandboxNote = (stderr: string): string =>
  SANDBOX_DENIAL.test(stderr)
    ? "\n--- note ---\n\"Operation not permitted\" may come from the sandbox (writes outside the workspace, credentials, network off). " +
      "If the command is really needed, retry it with unsandboxed: true and a reason: the user will be asked to approve it."
    : "";

// The command runs in its own process group: on timeout or stop the whole group is killed, background processes included.
export async function runSandboxed(file: string, argv: string[], signal: AbortSignal, options: { unsandboxed?: boolean } = {}): Promise<string> {
  const { unsandboxed = false } = options;
  if (unsandboxed) await assertCanLeaveSandbox();
  const command = unsandboxed ? { file, argv } : await sandboxed(file, argv);
  signal.throwIfAborted();

  return await new Promise<string>((resolve) => {
    const child = spawn(command.file, command.argv, {
      cwd: WORKSPACE,
      env: unsandboxed ? process.env : cleanEnv(),
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const killGroup = () => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {}
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup();
    }, TIMEOUT_MS);

    signal.addEventListener("abort", killGroup, { once: true });

    child.stdout.on("data", (chunk) => (stdout = append(stdout, chunk)));
    child.stderr.on("data", (chunk) => (stderr = append(stderr, chunk)));
    child.on("error", (err) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", killGroup);
      resolve(`exit code: error\n--- stderr ---\n${err.message}`);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", killGroup);
      killGroup();
      const status = timedOut ? "timeout" : signal.aborted ? "stopped by the user" : String(code ?? "error");
      resolve(
        `exit code: ${status}${timedOut ? ` (over ${TIMEOUT_MS / 1000}s)` : ""}\n` +
          `--- stdout ---\n${tail(stdout)}\n--- stderr ---\n${tail(stderr)}` +
          (unsandboxed || status === "0" ? "" : sandboxNote(stderr))
      );
    });
  });
}
