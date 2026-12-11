import agents from './agents/index.js';
import date from './date/index.js';
import lists from './lists/index.js';
import { AgentTool } from './models.js';
import sleep from './sleep/index.js';

export default {
  date,
  sleep,
  ...lists,
  ...agents,
} as Record<string, AgentTool>;
