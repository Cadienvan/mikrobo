export const PAGE = /* html */ `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<title>MIKROBO</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: light dark; --bg: #fff; --fg: #1a1a1a; --mut: #8a8a8a; --line: #e4e4e4; --card: #f6f6f6; --user: #e8f0fe; }
  @media (prefers-color-scheme: dark) { :root { --bg: #151515; --fg: #e6e6e6; --mut: #7d7d7d; --line: #2a2a2a; --card: #1e1e1e; --user: #1d2a44; } }
  * { box-sizing: border-box; }
  body { margin: 0; height: 100vh; display: grid; grid-template-columns: 1fr 340px; background: var(--bg); color: var(--fg); font: 14px/1.45 system-ui, sans-serif; }
  h2 { margin: 0 0 12px; font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--mut); }
  section { padding: 20px 24px; overflow-y: auto; }
  aside { padding: 20px 16px; overflow-y: auto; border-left: 1px solid var(--line); }
  .msg { margin: 0 0 12px; padding: 10px 14px; border-radius: 10px; white-space: pre-wrap; max-width: 80ch; }
  .msg.user { background: var(--user); margin-left: auto; width: fit-content; }
  .msg.assistant { background: var(--card); }
  .side { color: var(--mut); font-size: 12px; margin: 0 0 8px; padding-left: 4px; overflow-wrap: anywhere; }
  .card { background: var(--card); border-radius: 10px; padding: 12px; margin-bottom: 12px; }
  .card header { display: flex; justify-content: space-between; align-items: center; font-weight: 600; }
  .badge { font-size: 11px; font-weight: 500; padding: 1px 8px; border-radius: 99px; border: 1px solid var(--line); color: var(--mut); }
  .badge.running { color: #2a7; border-color: #2a7; }
  .badge.error, .badge.killed { color: #c44; border-color: #c44; }
  .prompt { color: var(--mut); font-size: 12px; margin: 6px 0; overflow-wrap: anywhere; }
  .log { max-height: 220px; overflow-y: auto; }
  .empty { color: var(--mut); }
</style>
</head>
<body>
<section id="main"><h2>Conversazione</h2></section>
<aside><h2>Agenti</h2><div id="agents"><p class="empty">Nessun agente attivo</p></div></aside>
<script>
  const main = document.getElementById("main");
  const agentsEl = document.getElementById("agents");
  const agents = new Map();
  let since = 0;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function clip(text, max) { return text.length > max ? text.slice(0, max) + "…" : text; }

  function agentCard(id, prompt) {
    if (agents.has(id)) return agents.get(id);
    agentsEl.querySelector(".empty")?.remove();
    const card = el("div", "card");
    const header = el("header");
    header.append(el("span", "", id));
    const badge = el("span", "badge running", "running");
    header.append(badge);
    const log = el("div", "log");
    card.append(header, el("div", "prompt", clip(prompt || "", 160)), log);
    agentsEl.prepend(card);
    const entry = { badge, log };
    agents.set(id, entry);
    return entry;
  }

  function line(container, text) {
    const stick = container.scrollTop + container.clientHeight >= container.scrollHeight - 40;
    container.append(el("p", "side", text));
    if (stick) container.scrollTop = container.scrollHeight;
  }

  function handle(e) {
    if (e.kind === "spawn") return void agentCard(e.agent, e.text);
    if (e.kind === "approval") return line(e.agent === "main" ? main : agentCard(e.agent).log, "⚠ " + e.text);

    if (e.agent === "main") {
      if (e.kind === "user" || e.kind === "assistant") {
        const stick = main.scrollTop + main.clientHeight >= main.scrollHeight - 80;
        main.append(el("div", "msg " + e.kind, e.text));
        if (stick) main.scrollTop = main.scrollHeight;
      } else if (e.kind === "tool") line(main, "→ " + clip(e.text, 200));
      else if (e.kind === "message") {
        line(main, "main ▸ " + e.to + ": " + clip(e.text, 200));
        if (agents.has(e.to)) line(agents.get(e.to).log, "main ▸ " + clip(e.text, 300));
      }
      return;
    }

    const card = agentCard(e.agent);
    if (e.kind === "status") {
      card.badge.textContent = e.text;
      card.badge.className = "badge " + e.text;
    } else if (e.kind === "tool") line(card.log, "→ " + clip(e.text, 160));
    else if (e.kind === "message") {
      line(card.log, "▸ " + e.to + ": " + clip(e.text, 300));
      if (e.to === "main") line(main, e.agent + " ▸ main: " + clip(e.text, 200));
    } else line(card.log, clip(e.text, 300));
  }

  async function poll() {
    try {
      const res = await fetch("/api/events?since=" + since);
      const body = await res.json();
      if (body.next < since) { location.reload(); return; }
      since = body.next;
      body.events.forEach(handle);
    } catch {}
    setTimeout(poll, 1000);
  }
  poll();
</script>
</body>
</html>`;
