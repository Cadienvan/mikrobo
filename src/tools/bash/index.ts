import { authorize, denial } from "#permissions.js";
import { assertCanLeaveSandbox, runSandboxed } from "#sandbox.js";
import { defineTool } from "#tools/models.js";
import { ESCAPE_PARAMETERS, escapeReason } from "../escape.js";

export default defineTool({
  name: "bash",
  description:
    "Runs a shell command (bash -c) in the workspace and returns exit code, stdout and stderr. 60 seconds timeout. " +
    "The user must approve every single command. It runs sandboxed: it can only write inside the workspace, " +
    "cannot read credentials or .env files, and has no network access unless the user turned it on. " +
    "If a command fails only because of the sandbox, it can be retried with unsandboxed and a reason: the user approves each such run.",
  parameters: {
    properties: {
      command: { type: "string", description: "The shell command to run" },
      ...ESCAPE_PARAMETERS,
    },
    required: ["command"],
  },
  exec: async ({ command, unsandboxed, reason }, { agentId, signal }) => {
    if (unsandboxed) {
      const why = escapeReason(reason);
      await assertCanLeaveSandbox();
      const decision = await authorize({ agentId, signal, action: "unsandboxed", command, reason: why });
      if (!decision.allow) return denial(decision);
      return await runSandboxed("/bin/bash", ["-c", command], signal, { unsandboxed: true });
    }
    const decision = await authorize({ agentId, signal, action: "bash", command });
    if (!decision.allow) return denial(decision);
    return await runSandboxed("/bin/bash", ["-c", command], signal);
  },
});
