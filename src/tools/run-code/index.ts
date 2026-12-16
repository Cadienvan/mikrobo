import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as nodePath from "node:path";
import { authorize, denial } from "#permissions.js";
import { defineTool } from "#tools/models.js";
import { WORKSPACE, isInside, resolvePath } from "#tools/files/paths.js";

const TIMEOUT_MS = 60_000;
const MAX_OUTPUT_CHARS = 20_000;
const NODE_EXTENSIONS = [".js", ".mjs", ".cjs"];
const NPM_SCRIPT_NAME = /^[\w:.-]+$/;

const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
const ALLOW_NETWORK = process.env.RUN_CODE_NETWORK === "1";
const UNSAFE_NO_SANDBOX = process.env.RUN_CODE_UNSAFE === "1";

// Seatbelt (macOS): lettura libera, scrittura solo nel workspace, nei temp e nella cache npm; rete negata.
const PROFILE = `
(version 1)
(allow default)
(deny file-write*)
(allow file-write*
  (subpath (param "WORKSPACE"))
  (subpath (param "TMP"))
  (subpath (param "NPM_CACHE"))
  (literal "/dev/null")
  (literal "/dev/dtracehelper"))
${ALLOW_NETWORK ? "" : "(deny network*)"}
`;

async function sandboxed(file: string, argv: string[]): Promise<{ file: string; argv: string[] }> {
  const available = process.platform === "darwin" && (await fs.access(SANDBOX_EXEC).then(() => true, () => false));
  if (!available) {
    if (UNSAFE_NO_SANDBOX) return { file, argv };
    throw new Error("Sandbox non disponibile su questo sistema: run_code è disabilitato (RUN_CODE_UNSAFE=1 per forzarlo)");
  }

  const params = {
    WORKSPACE: await fs.realpath(WORKSPACE),
    TMP: await fs.realpath(os.tmpdir()),
    NPM_CACHE: nodePath.join(os.homedir(), ".npm"),
  };
  const defines = Object.entries(params).flatMap(([key, value]) => ["-D", `${key}=${value}`]);
  return { file: SANDBOX_EXEC, argv: [...defines, "-p", PROFILE, file, ...argv] };
}

// Si tiene la coda: gli errori stanno in fondo all'output.
function tail(text: string): string {
  return text.length > MAX_OUTPUT_CHARS ? `[...troncato...]\n${text.slice(-MAX_OUTPUT_CHARS)}` : text;
}

async function buildCommand(runner: string, target: string, args: string[]): Promise<{ file: string; argv: string[] }> {
  if (runner === "node") {
    const script = resolvePath(target);
    if (!isInside(await fs.realpath(WORKSPACE), await fs.realpath(script).catch(() => script))) {
      throw new Error(`"${target}" è fuori dalla cartella di lavoro`);
    }
    if (!NODE_EXTENSIONS.includes(nodePath.extname(script))) {
      throw new Error(`Con runner "node" il target deve essere un file ${NODE_EXTENSIONS.join(", ")}`);
    }
    await fs.access(script).catch(() => {
      throw new Error(`"${target}" non esiste`);
    });
    return { file: process.execPath, argv: [script, ...args] };
  }

  if (runner === "npm") {
    if (!NPM_SCRIPT_NAME.test(target)) throw new Error(`Nome di script npm non valido: "${target}"`);
    return { file: "npm", argv: ["run", target, ...(args.length ? ["--", ...args] : [])] };
  }

  throw new Error(`Runner non supportato: "${runner}" (solo "node" o "npm")`);
}

export default defineTool({
  name: "run_code",
  description:
    "Runs JavaScript code in the workspace and returns exit code, stdout and stderr. Only two runners exist: " +
    "\"node\" runs the script file given as target (.js, .mjs, .cjs); \"npm\" runs the package.json script " +
    "named by target (like `npm run <target>`). Nothing else can be executed. 60 seconds timeout. " +
    "The user must approve each run. The code runs sandboxed: it can only write inside the workspace and has no network access.",
  parameters: {
    properties: {
      runner: { type: "string", description: "\"node\" or \"npm\"" },
      target: { type: "string", description: "node: path of the script file. npm: name of the package.json script" },
      args: { type: "array", items: { type: "string" }, description: "Extra arguments passed to the script" },
    },
    required: ["runner", "target"],
  },
  exec: async ({ runner, target, args = [] }, _rl, { agentId }) => {
    const decision = await authorize({ agentId, action: "run_code", runner, target, args });
    if (!decision.allow) return denial(decision);

    const command = await buildCommand(runner, target, args);
    const { file, argv } = await sandboxed(command.file, command.argv);

    return await new Promise<string>((resolve) => {
      execFile(
        file,
        argv,
        { cwd: WORKSPACE, timeout: TIMEOUT_MS, maxBuffer: 5 * 1024 * 1024 },
        (error, stdout, stderr) => {
          const timedOut = error?.killed === true;
          const code = error ? (timedOut ? "timeout" : String((error as any).code ?? "errore")) : "0";
          resolve(
            `exit code: ${code}${timedOut ? ` (oltre ${TIMEOUT_MS / 1000}s)` : ""}\n` +
              `--- stdout ---\n${tail(stdout)}\n--- stderr ---\n${tail(stderr)}`
          );
        }
      );
    });
  },
});
