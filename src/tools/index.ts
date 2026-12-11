import date from './date.js';
import listAdd from './list-add.js';
import listCreate from './list-create.js';
import listRemove from './list-remove.js';
import { AgentTool } from './models.js';

export default {
  date,
  list_create: listCreate,
  list_add: listAdd,
  list_remove: listRemove,
} as Record<string, AgentTool>;
