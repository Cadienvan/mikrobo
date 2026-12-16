import { authorize, denial } from "#permissions.js";
import { runSandboxed } from "#sandbox.js";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "bash",
  description:
    "Runs a shell command (bash -c) in the workspace and returns exit code, stdout and stderr. 60 seconds timeout. " +
    "The user must approve every single command. It runs sandboxed: it can only write inside the workspace, " +
    "cannot read credentials or .env files, and has no network access unless the user turned it on.",
  parameters: {
    properties: {
      command: { type: "string", description: "The shell command to run" },
    },
    required: ["command"],
  },
  exec: async ({ command }, { agentId, signal }) => {
    const decision = await authorize({ agentId, signal, action: "bash", command });
    if (!decision.allow) return denial(decision);
    return await runSandboxed("/bin/bash", ["-c", command], signal);
  },
});
