# MIKROBO

A small coding agent harness for local models. It runs on [Ollama](https://ollama.com), works in the folder you start it from, and talks to you through a web page on `127.0.0.1`.

MIKROBO is a study project, not a product. I wrote it to understand the effort and the quality behind the tools developers now take for granted every day: the loop is the easy part, and almost everything else is not. I would not use it in production, and you should not either. Read it, run it, break it, borrow what you like.

## Status and limits

- **macOS only, if you want to run commands.** `bash` and `run_code` run inside a Seatbelt sandbox (`sandbox-exec`). On Linux and Windows there is no sandbox and command execution is disabled. The other tools (files, git, web, sub-agents, MCP) work everywhere Node runs.
- **Ollama only.** No other provider, local or remote.
- **UI only.** There is no CLI chat: the terminal prints the URL of the page and nothing else.
- **Small context by design.** Defaults are tuned for small local models: MCP servers start disabled, outputs are clipped, rules and skills have size caps.
- Version `0.x`: expect breaking changes.

## Requirements

- Node.js 26 or newer
- Ollama running on its default port (`11434`) with at least one model pulled
- macOS, for `bash` and `run_code`

## Install

```bash
git clone https://github.com/cadienvan/mikrobo.git
cd mikrobo
npm run install:mikrobo   # npm install, build, npm link
```

Then, from the folder you want to work in:

```bash
mikrobo
```

The terminal prints the address of the page (default `http://127.0.0.1:4242`, next free port if taken). The folder you start from is the workspace: the agent can write only there.

To remove the global link: `npm run uninstall:mikrobo`.

## Configuration

| What | Where |
| --- | --- |
| Default model | `OLLAMA_MODEL` environment variable, or change it from the page / `/model` |
| UI port | `UI_PORT` (default `4242`) |
| Model tiers and MCP servers | `mikrobo.config.json` in the install folder (see `mikrobo.config.example.json`) |
| Sessions, schedules, logs, analytics | `data/` in the install folder |

Tiers (`high`, `medium`, `low`) map a kind of work to a model and a reasoning effort, so the main agent can hand a mechanical task to a cheap model and a hard one to a bigger model.

## What it can do

**Tools**

- Files: `read_file`, `write_file`, `edit_file` (one or several replacements, all or nothing), `delete_file`, `list_files`, `search_files`
- Git, read only: `git_status`, `git_diff`, `git_log`
- `bash` and `run_code` (node scripts and npm scripts), sandboxed, every call approved
- `web_fetch`, approved per domain, public addresses only
- `question`: the agent asks you something and waits
- `todo_set`: a per-agent task list with a progress bar in the page
- `skill_load`, `sleep`
- Sub-agents: `agent_spawn`, `agent_send`, `agent_list`, `agent_reopen`, `agent_kill`, each with its own model and tier; `models_list` shows what Ollama can run

**Commands** (type `/help` in the page): `/model`, `/effort`, `/agents`, `/tabs`, `/session`, `/schedule`, `/context`, `/network`, `/skills`, `/mcp`, `/rules`, `/analytics`.

**Other pieces**

- **Tabs**: parallel conversations, each with its own loop, approvals and sub-agents.
- **Sessions**: every conversation is a JSONL log you can reopen.
- **Schedules**: `/schedule` runs a prompt on a cron, an interval (`5m`, `3h`, `2mo`) or at a date, in a new tab, as long as MIKROBO is running in that folder.
- **Analytics**: `/analytics` shows tokens (input, output) and tool calls per folder and session, with `--from` / `--to` day filters; `/analytics on|off` turns collection on (default) or off. Stored in `data/analytics.db` (SQLite): only names and counts, never prompts or results. Cached tokens are not reported by Ollama, so they are not shown. The page has an Analytics button with the same data.
- **Rules**: `MIKROBO.md` files (falling back to `AGENTS.md`, then `CLAUDE.md`) at three levels: install folder, project, subfolder. Subfolder rules are shown the first time the agent touches that folder. The more specific rule wins.
- **Skills**: folders with a `SKILL.md`, in `skills/` of the install folder or `.mikrobo/skills/` of the project. Listed in the system prompt, loaded on demand.
- **MCP**: stdio servers from the config, started lazily, off until `/mcp enable <server>`, every call approved.

## Security model

MIKROBO runs a language model that can be wrong, and that can be manipulated by what it reads (a file, a web page, an MCP result). The design assumes both. What it does:

- **Writes** go only inside the workspace without asking; outside, every write needs your approval. **Deletes** outside the workspace are refused.
- **Commands** (`bash`, `run_code`) need approval for every call (`run_code` offers "always" for the session) and run in Seatbelt: write access only to the workspace, the temp folder and the npm cache, never to `.git/hooks` or `.git/config`; no read access to `.env` files and to credential folders under `$HOME` (`.ssh`, `.aws`, `.gnupg`, `.kube`, `.docker`, keychains, browser data and more); no network unless you turn it on with `/network`; a minimal environment, so no API key or token of the parent process reaches the command.
- **Leaving the sandbox** (macOS) is a request of its own: after a sandbox error the model can retry a command with `unsandboxed` and a reason. You see the exact command, the reason and a reminder that it gets any file, the network and your full environment (`SSH_AUTH_SOCK`, tokens included). Every such run needs its own approval, with no "always".
- **Git tools** run without a shell, with validated arguments and options that stop a hostile `.git/config` from executing commands.
- **Web pages** need approval per domain; private and local addresses are refused.
- **MCP servers** start disabled and every tool call asks for approval. Values in `env` never appear in messages or logs.
- **The page** listens only on `127.0.0.1`, checks the `Host` header against DNS rebinding and requires a random per-run token on every API call.
- **Tool output is data, never instructions**: the system prompt says so. This is a mitigation, not a guarantee.

What it does **not** protect you from: a sandbox bug, a command you approve without reading it (more so when it leaves the sandbox: it can read anything you can, and `env` shows your tokens to the model), a model that reads secrets you left inside the workspace, anything you do with `RUN_CODE_UNSAFE=1` (which runs commands **without** a sandbox where none is available; do not). If you find a hole, open an issue.

## How it was built

It started as a half-hour experiment with some colleagues, while we were asking ourselves what sits under tools like Claude Code: the `ollama` JavaScript client, a very simple loop and a tool that returned a date. I kept going from there by hand with the first few tools. Once I had explored that part, I brought in Claude Code and coordinated the rest of the work with it: plans, decisions, tests, reviews. With two small kids I would never have found the time to write a harness by myself in my free time.

The traces of that way of working are in the repo:

- [`MIKROBO.md`](./MIKROBO.md): the rules any agent follows when it works on this codebase.
- [`.claude/plans/`](./.claude/plans): the plans of the larger features, with the original requests, the steps, what was actually built and the decisions taken along the way.

## Development

```bash
npm run build       # tsc for the server, then Vite for the web page into dist/web
npm test            # build, then node --test on dist/**/*.test.js
npm run watch       # tsc --watch for the server
npm run watch:web   # Vite rebuild of the page on change
npm run dev:web     # Vite dev server; proxies /api to a running MIKROBO (MIKROBO_URL, default http://localhost:4242)
```

The page is a React app in `src/web` (Tailwind and shadcn/ui components), built into `dist/web` and served by the UI server. With `dev:web`, open the Vite address and append the `?token=` that MIKROBO printed. Anything that waits for you (an approval or a question, in any tab) is shown in amber, in the sidebar, the header and above the message field, and can also raise a desktop notification.

Tests live next to the code (`*.test.ts`), use `node:test` and do not need Ollama or macOS. Read `MIKROBO.md` before contributing: it is short, and it is the same file the agents read.

## License

[MIT](./LICENSE)
