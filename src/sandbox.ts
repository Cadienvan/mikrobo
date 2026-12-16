import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { isNetworkOn } from "./network.js";
import { WORKSPACE } from "./tools/files/paths.js";

const TIMEOUT_MS = 60_000;
const MAX_OUTPUT_CHARS = 20_000;
const MAX_BUFFER_CHARS = 5 * 1024 * 1024;
const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
const UNSAFE_NO_SANDBOX = process.env.RUN_CODE_UNSAFE === "1";

// Cartelle di credenziali, cronologie e dati dei browser sotto $HOME: non si leggono.
const SECRET_PATHS = [
  ".ssh", ".aws", ".gnupg", ".azure", ".kube", ".docker", ".claude",
  ".config/gcloud", ".config/gh", ".npmrc", ".netrc", ".pypirc", ".git-credentials",
  ".zsh_history", ".bash_history",
  "Library/Keychains", "Library/Cookies", "Library/Safari", "Library/Messages", "Library/Mail",
  "Library/Application Support/Google/Chrome", "Library/Application Support/Firefox",
];

// Servizi Mach che permettono di uscire dalla sandbox (aprire app, Apple Events) o di leggere clipboard e portachiavi.
const DENIED_SERVICES = [
  "com.apple.coreservices.launchservicesd",
  "com.apple.coreservices.appleevents",
  "com.apple.lsd.mapdb",
  "com.apple.lsd.modifydb",
  "com.apple.pasteboard.1",
  "com.apple.SecurityServer",
];

// Seatbelt (macOS), le regole successive prevalgono: scrittura solo in workspace, temp e cache npm
// (esclusi .git/hooks e .git/config); niente lettura di credenziali e .env; segnali solo ai propri processi.
function profile(network: boolean): string {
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
  (subpath (string-append (param "WORKSPACE") "/.git/hooks"))
  (literal (string-append (param "WORKSPACE") "/.git/config")))
(deny file-read*
  ${secrets}
  (regex #"/\\.env($|\\.)"))
(deny mach-lookup
  ${services})
(deny signal (target others))
(allow signal (target self))
(allow signal (target pgrp))
${network ? "" : "(deny network*)"}
`;
}

export async function sandboxed(file: string, argv: string[]): Promise<{ file: string; argv: string[] }> {
  const available = process.platform === "darwin" && (await fs.access(SANDBOX_EXEC).then(() => true, () => false));
  if (!available) {
    if (UNSAFE_NO_SANDBOX) return { file, argv };
    throw new Error("Sandbox non disponibile su questo sistema: esecuzione disabilitata (RUN_CODE_UNSAFE=1 per forzarla)");
  }

  const params = {
    WORKSPACE: await fs.realpath(WORKSPACE),
    TMP: await fs.realpath(os.tmpdir()),
    NPM_CACHE: path.join(os.homedir(), ".npm"),
    HOME: os.homedir(),
  };
  const defines = Object.entries(params).flatMap(([key, value]) => ["-D", `${key}=${value}`]);
  return { file: SANDBOX_EXEC, argv: [...defines, "-p", profile(isNetworkOn()), file, ...argv] };
}

// Ambiente minimo: nessuna chiave API o token del processo padre arriva al comando.
function cleanEnv(): NodeJS.ProcessEnv {
  const keep = ["PATH", "HOME", "TMPDIR", "LANG", "USER", "LOGNAME"];
  return { ...Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]])), TERM: "dumb" };
}

// Si tiene la coda: gli errori stanno in fondo all'output.
function tail(text: string): string {
  return text.length > MAX_OUTPUT_CHARS ? `[...troncato...]\n${text.slice(-MAX_OUTPUT_CHARS)}` : text;
}

function append(buffer: string, chunk: Buffer): string {
  const next = buffer + chunk.toString("utf-8");
  return next.length > MAX_BUFFER_CHARS ? next.slice(-MAX_BUFFER_CHARS) : next;
}

// Il comando gira in un process group proprio: al timeout o allo stop si uccide l'intero gruppo, compresi i processi in background.
export async function runSandboxed(file: string, argv: string[], signal: AbortSignal): Promise<string> {
  const command = await sandboxed(file, argv);
  signal.throwIfAborted();

  return await new Promise<string>((resolve) => {
    const child = spawn(command.file, command.argv, {
      cwd: WORKSPACE,
      env: cleanEnv(),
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
      resolve(`exit code: errore\n--- stderr ---\n${err.message}`);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", killGroup);
      killGroup();
      const status = timedOut ? "timeout" : signal.aborted ? "interrotto dall'utente" : String(code ?? "errore");
      resolve(
        `exit code: ${status}${timedOut ? ` (oltre ${TIMEOUT_MS / 1000}s)` : ""}\n` +
          `--- stdout ---\n${tail(stdout)}\n--- stderr ---\n${tail(stderr)}`
      );
    });
  });
}
