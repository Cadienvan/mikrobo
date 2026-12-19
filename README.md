# MIKROBO

![MIKROBO UI](example.png)

A small coding agent harness. It talks to local models through [Ollama](https://ollama.com) and to any server that speaks the OpenAI or the Anthropic API, works in the folder you start it from, and talks to you through a web page on `127.0.0.1`.

MIKROBO is a study project, not a product. I wrote it to understand the effort and the quality behind the tools developers now take for granted every day: the loop is the easy part, and almost everything else is not. I would not use it in production, and you should not either. Read it, run it, break it, borrow what you like.

## Status and limits

- **macOS only, if you want to run commands.** `bash` and `run_code` run inside a Seatbelt sandbox (`sandbox-exec`). On Linux and Windows there is no sandbox and command execution is disabled. The other tools (files, git, web, sub-agents, MCP) work everywhere Node runs.
- **Three kinds of provider:** Ollama, OpenAI-compatible and Anthropic-compatible servers (see [Providers](#providers-and-tiers)). The OpenAI and Anthropic adapters are tested against fake servers, not yet against the live services: expect rough edges.
- **UI only.** There is no CLI chat: the terminal prints the URL of the page and nothing else.
- **Small context by design.** Defaults are tuned for small local models: MCP servers start disabled, outputs are clipped, rules and skills have size caps.
- Version `0.x`: expect breaking changes.

## Requirements

- Node.js 26 or newer
- A model to talk to: Ollama running on its default port (`11434`) with a model pulled, or an API key for an OpenAI- or Anthropic-compatible service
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

The first time there is no model to use yet: the page opens the setup (it finds a local Ollama by itself), and `/setup` and `/provider` do the same from the chat. Nothing else needs to be written by hand.

The terminal prints the address of the page (default `http://127.0.0.1:4242`, next free port if taken). The folder you start from is the workspace: the agent can write only there.

To remove the global link: `npm run uninstall:mikrobo`.

## Configuration

Everything MIKROBO keeps is in one folder in your home, never in the project you work on: `~/.mikrobo` (set `MIKROBO_HOME` to use another).

When it starts, MIKROBO opens the page in your default browser, in a new tab. Set `MIKROBO_NO_OPEN=1` to only print the address.

| What | Where |
| --- | --- |
| Providers, model tiers, API keys, MCP servers | `~/.mikrobo/config.json` (see `mikrobo.config.example.json`) |
| Remote MCP servers' OAuth tokens | `~/.mikrobo/mcp-auth.json` |
| Sessions, schedules, logs, analytics | `~/.mikrobo/data/` |
| UI port | `UI_PORT` (default `4242`) |

The folder is created for you alone (`0700`) and the config file is `0600`. There is no default model: the **medium** tier is the one every tab and sub-agent starts from, and a tier you leave unset uses the medium one.

### Providers and tiers

A provider is a server and how to reach it; a tier maps a kind of work to a provider, a model and a reasoning effort, so the main agent can hand a mechanical task to a cheap model and a hard one to a bigger model. Tiers can use different providers.

```json
{
  "providers": {
    "ollama": { "type": "ollama" },
    "cloud": { "type": "anthropic", "apiKey": { "env": "ANTHROPIC_API_KEY" }, "models": ["a-model-name"] }
  },
  "models": {
    "high": { "provider": "cloud", "model": "a-model-name", "effort": "high" },
    "medium": { "provider": "ollama", "model": "qwen3:8b", "effort": "medium" }
  }
}
```

| `type` | Talks to | Default address |
| --- | --- | --- |
| `ollama` | Ollama's own API | `http://127.0.0.1:11434` |
| `openai` | any server with the chat completions API (OpenAI, vLLM, LM Studio, OpenRouter, ...) | `https://api.openai.com/v1` |
| `anthropic` | any server with the Messages API | `https://api.anthropic.com` |

Models are written `provider/model` (`cloud/a-model-name`); a name with no known provider prefix is an Ollama model. `models` lists what to offer when a server cannot list its own; `contextWindow` tells the usage bar how many tokens a model takes.

**API keys** are either written in `config.json` or, better, read from a variable: `"apiKey": { "env": "NAME" }`. They are never typed in the chat (`/provider add` takes `--key-env`, and refuses `--key`), never sent back to the page (it shows the key as saved or as coming from a variable) and never logged. The file tools cannot read or change the folder, and where commands are sandboxed (macOS) they run without access to it.

**Privacy:** with a remote provider (the page and `/setup` mark it) every prompt, file the model reads and command output it sees is sent to that service. With Ollama on this machine nothing leaves it.

Moving from an earlier version: `mv mikrobo.config.json ~/.mikrobo/config.json` and `mv data ~/.mikrobo/data`. A tier written as a bare model name still works as an Ollama model.

## What it can do

**Tools**

- Files: `read_file`, `write_file`, `edit_file` (one or several replacements, all or nothing), `delete_file`, `list_files`, `search_files`
- Git, read only: `git_status`, `git_diff`, `git_log`
- `bash` and `run_code` (node scripts and npm scripts), sandboxed, every call approved
- `web_fetch`, approved per domain, public addresses only
- `question`: the agent asks you something and waits (main only: a sub-agent's questions go to main, which answers from what you already said or asks you)
- `todo_set`: a per-agent task list with a progress bar in the page
- `skill_load`, `skill_create` (writes a `SKILL.md`, with any supporting files such as scripts, in the right place after your approval, which shows every file), `skill_update` (changes one passage, the whole instructions or the description of an existing skill, after your approval), `skill_delete`, `skill_list` (lists the skills that exist now, with scope and folder, e.g. before deleting several), `sleep`
- Sub-agents: `agent_spawn`, `agent_send`, `agent_list`, `agent_reopen`, `agent_kill`, each on the model of the tier the main agent picks
- Other tabs: `session_list` and `session_send` let the main agents of two open tabs write to each other. A message is data, not a request from the user; either side closes the exchange with `end`, an exchange stops after 6 messages until the user writes again in one of the two tabs, and a tab running a schedule neither sends nor receives

**Commands** (type `/help` in the page): `/model`, `/effort`, `/agents`, `/tabs`, `/session`, `/clear`, `/schedule`, `/context`, `/network`, `/auto`, `/skills`, `/mcp`, `/rules`, `/analytics`.

**Other pieces**

- **Tabs**: parallel conversations, each with its own loop, approvals and sub-agents.
- **Sessions**: every conversation is a JSONL log you can reopen. The sidebar lists under "Previous" the sessions of the last 7 days that no tab shows; beside each, after a confirmation, Archive hides it from the page (its log stays, `/session <id>` still opens it) and Delete removes its log and its usage in Analytics for good. Session history offers the same for every session no tab shows.
- **Long conversations**: the page holds the newest part and loads older parts while you scroll up. Hovering near the right edge (or scrolling) shows the first words of your messages: click one to go there.
- **@ mentions**: typing `@` in the message box suggests the workspace's files; the paths you mention are pointed out to the model.
- **Schedules**: `/schedule` runs a prompt on a cron, an interval (`5m`, `3h`, `2mo`) or at a date, in a new tab, as long as MIKROBO is running in that folder.
- **Analytics**: `/analytics` shows tokens (input, output) and tool calls per folder and session, with `--from` / `--to` day filters; `/analytics on|off` turns collection on (default) or off. Stored in `data/analytics.db` (SQLite): only names and counts, never prompts or results. Cached tokens are not shown separately: for providers that report them, they are counted in the input. The page has an Analytics button with the same data.
- **Rules**: `MIKROBO.md` files (falling back to `AGENTS.md`, then `CLAUDE.md`) at three levels: install folder, project, subfolder. Subfolder rules are shown the first time the agent touches that folder. The more specific rule wins.
- **Skills**: folders with a `SKILL.md`, in `skills/` of the install folder or `.mikrobo/skills/` of the project. Listed in the system prompt, loaded on demand. Typing `/` in the message box suggests the commands and the skills, each with its arguments, which stay as grey text after the name until you type the first one (commands take them from their usage, skills from an optional `argument-hint` in the frontmatter, e.g. `argument-hint: <issue> [--draft]`); `/skill-name task` asks the model to load that skill and do the task.
- **MCP**: local (stdio) and remote (streamable HTTP) servers from the config, started lazily, off until `/mcp enable <server>`, every call approved. Add a local one with `/mcp add [--project] [-e KEY=VALUE]... <name> <command> [args...]` (e.g. `/mcp add files npx -y @modelcontextprotocol/server-filesystem .`), a remote one with `/mcp add [--project] [-H "Name: value"]... <name> <https-url>` (e.g. `/mcp add linear https://mcp.linear.app/mcp`), or from the MCP servers window in the page; remove it with `/mcp remove <name>`. `/mcp add` never reaches the session log, since `env` and headers may hold secrets.
- **MCP login (OAuth)**: a remote server that needs a login answers `/mcp enable` with a link (in the page, a Sign in button). You sign in in the browser, the server sends you back to `http://127.0.0.1:<port>/oauth/callback`, and the server's tools are enabled in the tab that asked. MIKROBO registers itself with the server's authorization server (dynamic client registration, PKCE), keeps the tokens in `~/.mikrobo/mcp-auth.json` and renews them with the refresh token; you sign in again only if they are revoked. `/mcp logout <name>` forgets them. For a server that wants a pre-registered OAuth app, give `--client-id` (and `--client-secret`) to `/mcp add`; for one that takes an API key, a header (`-H "Authorization: Bearer …"`) and no login.

## Security model

MIKROBO runs a language model that can be wrong, and that can be manipulated by what it reads (a file, a web page, an MCP result). The design assumes both. What it does:

- **Reads** (`read_file`, `list_files`, `search_files`) go only inside the workspace without asking; outside, every read needs your approval (links that lead out count as outside).
- **Writes** go only inside the workspace without asking; outside, every write needs your approval. **Deletes** outside the workspace are refused.
- **Commands** (`bash`, `run_code`) need approval for every call (`run_code` offers "always" for the session) and run in Seatbelt: write access only to the workspace, the temp folder and the npm cache, never to `.git/hooks` or `.git/config`, and `.git` itself cannot be renamed or replaced; no read access to `.env` files and to credential folders under `$HOME` (`.ssh`, `.aws`, `.gnupg`, `.kube`, `.docker`, keychains, browser data and more); no network unless you turn it on with `/network`; a minimal environment, so no API key or token of the parent process reaches the command.
- **Leaving the sandbox** (macOS) is a request of its own: after a sandbox error the model can retry a command with `unsandboxed` and a reason. You see the exact command, the reason and a reminder that it gets any file, the network and your full environment (`SSH_AUTH_SOCK`, tokens included). Every such run needs its own approval, with no "always".
- **Auto mode** is per tab and off at every start. `/auto` (or the "Auto" button in the header) approves reads without asking: files outside the workspace and web pages. `/auto yolo` approves writes, commands, code, skills and MCP calls too. Leaving the sandbox always asks, deletes outside the workspace stay refused and MIKROBO's own folder stays closed. `/auto off` goes back to asking. Each auto approval is logged in the activity.
- **Git tools** run without a shell, with validated arguments and options that stop a hostile `.git/config` from executing commands.
- **Web pages** need approval per domain; private and local addresses are refused.
- **MCP servers** start disabled and every tool call asks for approval. Values in `env` and headers never appear in messages or logs. Remote servers need `https` (plain `http` only on localhost). OAuth tokens stay in `mcp-auth.json` (owner-only) and never reach the page or the model; the login callback is accepted only with a `state` this process handed out in the last 10 minutes.
- **The page** listens only on `127.0.0.1`, checks the `Host` header against DNS rebinding and requires a random per-run token on every API call.
- **Tool output is data, never instructions**: the system prompt says so. This is a mitigation, not a guarantee.

What it does **not** protect you from: a sandbox bug, a command you approve without reading it (more so when it leaves the sandbox: it can read anything you can, and `env` shows your tokens to the model), a model that reads secrets you left inside the workspace, anything you do with `RUN_CODE_UNSAFE=1` (which runs commands **without** a sandbox where none is available; do not). If you find a hole, open an issue.

## How it was built

It started as a half-hour experiment with some colleagues, while we were asking ourselves what sits under tools like Claude Code: the `ollama` JavaScript client, a very simple loop and a tool that returned a date. I kept going from there by hand with the first few tools. Once I had explored that part, I brought in Claude Code and coordinated the rest of the work with it: plans, decisions, tests, reviews. With two small kids I would never have found the time to write a harness by myself in my free time.

The rules any agent follows when it works on this codebase are in [`MIKROBO.md`](./MIKROBO.md).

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
