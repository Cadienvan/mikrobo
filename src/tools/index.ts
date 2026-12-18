import agents from './agents/index.js';
import bash from './bash/index.js';
import files from './files/index.js';
import git from './git/index.js';
import { AgentTool } from './models.js';
import question from './question/index.js';
import runCode from './run-code/index.js';
import sessions from './sessions/index.js';
import skill from './skill/index.js';
import skillCreate from './skill/create.js';
import skillDelete from './skill/delete.js';
import skillList from './skill/list.js';
import skillUpdate from './skill/update.js';
import sleep from './sleep/index.js';
import todo from './todo/index.js';
import webFetch from './web-fetch/index.js';

export default {
  ...files,
  ...git,
  run_code: runCode,
  bash,
  sleep,
  todo_set: todo,
  skill_load: skill,
  skill_list: skillList,
  skill_create: skillCreate,
  skill_update: skillUpdate,
  skill_delete: skillDelete,
  question,
  web_fetch: webFetch,
  ...agents,
  ...sessions,
} as Record<string, AgentTool>;
