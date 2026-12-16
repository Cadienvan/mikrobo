import agents from './agents/index.js';
import files from './files/index.js';
import { AgentTool } from './models.js';
import runCode from './run-code/index.js';
import sleep from './sleep/index.js';

export default {
  ...files,
  run_code: runCode,
  sleep,
  ...agents,
} as Record<string, AgentTool>;
