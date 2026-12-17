// The two parameters bash and run_code share to ask for a run outside the sandbox.
export const ESCAPE_PARAMETERS = {
  unsandboxed: {
    type: "boolean",
    description: "Only after a sandbox error (\"Operation not permitted\") and only if the command is really needed: runs it outside the sandbox, if the user approves",
  },
  reason: { type: "string", description: "Required with unsandboxed: why the command must leave the sandbox, in a sentence the user can judge" },
} as const;

export function escapeReason(reason: string | undefined): string {
  const why = reason?.trim();
  if (!why) throw new Error("unsandboxed needs a reason: say why the command must leave the sandbox");
  return why;
}
