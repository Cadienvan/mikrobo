import * as fs from "node:fs/promises";
import * as nodePath from "node:path";
import { authorize, denial } from "#permissions.js";
import { assertCanLeaveSandbox, runSandboxed } from "#sandbox.js";
import { defineTool } from "#tools/models.js";
import { WORKSPACE, isInside, resolvePath } from "#tools/files/paths.js";
import { ESCAPE_PARAMETERS, escapeReason } from "../escape.js";

const NODE_EXTENSIONS = [".js", ".mjs", ".cjs", ".ts", ".mts", ".cts"];
const NPM_SCRIPT_NAME = /^[\w:.-]+$/;

async function buildCommand(runner: string, target: string, args: string[]): Promise<{ file: string; argv: string[] }> {
  if (runner === "node") {
    const script = resolvePath(target);
    if (!isInside(await fs.realpath(WORKSPACE), await fs.realpath(script).catch(() => script))) {
      throw new Error(`"${target}" is outside the workspace`);
    }
    if (!NODE_EXTENSIONS.includes(nodePath.extname(script))) {
      throw new Error(`With runner "node" the target must be a ${NODE_EXTENSIONS.join(", ")} file`);
    }
    await fs.access(script).catch(() => {
      throw new Error(`"${target}" does not exist`);
    });
    return { file: process.execPath, argv: [script, ...args] };
  }

  if (runner === "npm") {
    if (!NPM_SCRIPT_NAME.test(target)) throw new Error(`Invalid npm script name: "${target}"`);
    return { file: "npm", argv: ["run", target, ...(args.length ? ["--", ...args] : [])] };
  }

  throw new Error(`Unsupported runner: "${runner}" (only "node" or "npm")`);
}

export default defineTool({
  name: "run_code",
  description:
    "Runs JavaScript or TypeScript code in the workspace and returns exit code, stdout and stderr. Only two runners exist: " +
    "\"node\" runs the script file given as target (.js, .mjs, .cjs, .ts, .mts, .cts); \"npm\" runs the package.json script " +
    "named by target (like `npm run <target>`). Nothing else can be executed. " +
    "TypeScript types are stripped, not checked: no enum or parameter properties, and relative imports need the .ts extension. 60 seconds timeout. " +
    "The user must approve each run. The code runs sandboxed: it can only write inside the workspace and has no network access unless the user turned it on. " +
    "If a run fails only because of the sandbox, it can be retried with unsandboxed and a reason: the user approves each such run.",
  parameters: {
    properties: {
      runner: { type: "string", description: "\"node\" or \"npm\"" },
      target: { type: "string", description: "node: path of the script file. npm: name of the package.json script" },
      args: { type: "array", items: { type: "string" }, description: "Extra arguments passed to the script" },
      ...ESCAPE_PARAMETERS,
    },
    required: ["runner", "target"],
  },
  exec: async ({ runner, target, args = [], unsandboxed, reason }, { agentId, signal }) => {
    const why = unsandboxed ? escapeReason(reason) : undefined;
    if (unsandboxed) await assertCanLeaveSandbox();
    const decision = await authorize(
      why
        ? { agentId, signal, action: "unsandboxed", command: [runner, target, ...args].join(" "), reason: why }
        : { agentId, signal, action: "run_code", runner, target, args },
    );
    if (!decision.allow) return denial(decision);

    const command = await buildCommand(runner, target, args);
    return await runSandboxed(command.file, command.argv, signal, { unsandboxed: !!unsandboxed });
  },
});
