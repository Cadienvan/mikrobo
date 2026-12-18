import type { ToolDefinition } from "../providers/types.js";

type PropertyTypes = {
  string: string;
  number: number;
  integer: number;
  boolean: boolean;
  array: string[];
};

type Properties = Record<string, { type: keyof PropertyTypes; items?: { type: "string" }; enum?: readonly string[]; description?: string }>;

type ToolArgs<P extends Properties, R extends keyof P> = {
  [K in R]: PropertyTypes[P[K]["type"]];
} & {
  [K in Exclude<keyof P, R>]?: PropertyTypes[P[K]["type"]];
};

export type AgentContext = { agentId: string; signal: AbortSignal };

export type AgentTool = ToolDefinition & {
  exec: (args: Record<string, any>, context: AgentContext) => Promise<string>;
};

export function defineTool<
  const P extends Properties,
  const R extends readonly (keyof P & string)[] = [],
>(definition: {
  name: string;
  description: string;
  parameters: { properties: P; required?: R };
  exec: (args: ToolArgs<P, R[number]>, context: AgentContext) => Promise<string>;
}): AgentTool {
  const { name, description, parameters, exec } = definition;
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties: parameters.properties,
        required: [...(parameters.required ?? [])],
      },
    },
    exec: exec as AgentTool["exec"],
  };
}
