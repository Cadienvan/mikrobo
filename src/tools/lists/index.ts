import { AgentTool } from "#tools/models.js";
import listAdd from "./add.js";
import listCreate from "./create.js";
import listIndex from "./list.js";
import listRemove from "./remove.js";

export default {
  list_create: listCreate,
  list_add: listAdd,
  list_remove: listRemove,
  list_index: listIndex,
} as Record<string, AgentTool>;
