import * as fs from "node:fs/promises";
import * as nodePath from "node:path";
import { authorize, denial } from "#permissions.js";
import { runSandboxed } from "#sandbox.js";
import { defineTool } from "#tools/models.js";
import { WORKSPACE, isInside, resolvePath } from "#tools/files/paths.js";

const NODE_EXTENSIONS = [".js", ".mjs", ".cjs", ".ts", ".mts", ".cts"];
const NPM_SCRIPT_NAME = /^[\w:.-]+$/;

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
    "Runs JavaScript or TypeScript code in the workspace and returns exit code, stdout and stderr. Only two runners exist: " +
    "\"node\" runs the script file given as target (.js, .mjs, .cjs, .ts, .mts, .cts); \"npm\" runs the package.json script " +
    "named by target (like `npm run <target>`). Nothing else can be executed. " +
    "TypeScript types are stripped, not checked: no enum or parameter properties, and relative imports need the .ts extension. 60 seconds timeout. " +
    "The user must approve each run. The code runs sandboxed: it can only write inside the workspace and has no network access unless the user turned it on.",
  parameters: {
    properties: {
      runner: { type: "string", description: "\"node\" or \"npm\"" },
      target: { type: "string", description: "node: path of the script file. npm: name of the package.json script" },
      args: { type: "array", items: { type: "string" }, description: "Extra arguments passed to the script" },
    },
    required: ["runner", "target"],
  },
  exec: async ({ runner, target, args = [] }, { agentId, signal }) => {
    const decision = await authorize({ agentId, signal, action: "run_code", runner, target, args });
    if (!decision.allow) return denial(decision);

    const command = await buildCommand(runner, target, args);
    return await runSandboxed(command.file, command.argv, signal);
  },
});
