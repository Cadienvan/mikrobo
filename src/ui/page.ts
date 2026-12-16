export const PAGE = /* html */ String.raw`<!doctype html>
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
  .chat { padding: 20px 24px 16px; display: flex; flex-direction: column; min-height: 0; }
  #main { flex: 1; overflow-y: auto; min-height: 0; }
  .net { text-transform: none; letter-spacing: 0; font-weight: 500; margin-left: 8px; padding: 1px 8px; border-radius: 99px; border: 1px solid var(--line); }
  .net.on { color: #c44; border-color: #c44; }
  #approvals { flex: none; }
  .approval { border: 1px solid #c90; background: var(--card); border-radius: 10px; padding: 10px 12px; margin: 8px 0 0; }
  .approval pre { margin: 6px 0 8px; white-space: pre-wrap; overflow-wrap: anywhere; font: 12.5px ui-monospace, Menlo, monospace; max-height: 160px; overflow-y: auto; }
  .approval button, #composer button { font: inherit; padding: 4px 14px; margin-right: 6px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); cursor: pointer; }
  .approval button.yes { border-color: #2a7; color: #2a7; } .approval button.no { border-color: #c44; color: #c44; }
  #composer { flex: none; display: flex; gap: 8px; margin-top: 12px; align-items: flex-end; }
  #composer textarea { flex: 1; font: inherit; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--line); background: var(--card); color: var(--fg); resize: none; }
  #composer button { margin: 0; padding: 8px 16px; }
  .notice { color: #c44; }
  aside { padding: 20px 16px; overflow-y: auto; border-left: 1px solid var(--line); }
  .msg { margin: 0 0 12px; padding: 10px 14px; border-radius: 10px; white-space: pre-wrap; max-width: 80ch; }
  .msg.md { white-space: normal; }
  .md > :first-child { margin-top: 0; } .md > :last-child { margin-bottom: 0; }
  .md p, .md ul, .md ol, .md pre, .md table, .md blockquote { margin: 0 0 .7em; }
  .md p { white-space: pre-wrap; }
  .md h1, .md h2, .md h3, .md h4 { margin: .9em 0 .4em; line-height: 1.25; text-transform: none; letter-spacing: 0; color: var(--fg); font-size: 1.1em; }
  .md h1 { font-size: 1.3em; } .md h2 { font-size: 1.2em; }
  .md code { background: var(--line); padding: 1px 5px; border-radius: 4px; font: 12.5px ui-monospace, Menlo, monospace; }
  .md pre { background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; overflow-x: auto; }
  .md pre code { background: none; padding: 0; }
  .md blockquote { border-left: 3px solid var(--line); padding-left: 12px; color: var(--mut); }
  .md table { border-collapse: collapse; } .md th, .md td { border: 1px solid var(--line); padding: 4px 10px; }
  .md a { color: inherit; }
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
  .thinking { color: var(--mut); font-size: 12px; margin: 0 0 8px; padding-left: 4px; }
  .thinking::after { content: "."; animation: dots 1.2s steps(1) infinite; }
  @keyframes dots { 0% { content: "."; } 33% { content: ".."; } 66% { content: "..."; } }
  .tokens { text-transform: none; letter-spacing: 0; font-weight: 400; margin-left: 8px; }
  .empty { color: var(--mut); }
</style>
</head>
<body>
<section class="chat">
  <h2>Conversazione<span class="tokens" id="tokens"></span><span class="net" id="net"></span></h2>
  <div id="main"></div>
  <div id="approvals"></div>
  <form id="composer"><textarea id="input" rows="2" placeholder="Scrivi un messaggio o /comando (Invio per inviare, Maiusc+Invio per andare a capo)"></textarea><button type="submit">Invia</button></form>
</section>
<aside><h2>Agenti</h2><div id="agents"><p class="empty">Nessun agente attivo</p></div></aside>
<script>
  const token = new URLSearchParams(location.search).get("token") || "";
  const main = document.getElementById("main");
  const agentsEl = document.getElementById("agents");
  const agents = new Map();
  let since = 0;
  let session = null;
  const totals = { input: 0, output: 0 };
  const thinkingEls = new Map();

  function setThinking(agent, on) {
    const container = agent === "main" ? main : agents.has(agent) ? agents.get(agent).log : null;
    thinkingEls.get(agent)?.remove();
    thinkingEls.delete(agent);
    if (!on || !container) return;
    const node = el("p", "thinking", "thinking");
    container.append(node);
    thinkingEls.set(agent, node);
    container.scrollTop = container.scrollHeight;
  }

  function usage(e) {
    totals.input += e.tokens.input;
    totals.output += e.tokens.output;
    document.getElementById("tokens").textContent = "token: " + totals.input + " in · " + totals.output + " out";
    const container = e.agent === "main" ? main : agentCard(e.agent).log;
    line(container, "token: " + e.tokens.input + " in · " + e.tokens.output + " out");
  }

  async function api(path, body) {
    const res = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: { "x-mikrobo-token": token, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 403) throw new Error("forbidden");
    return res.json();
  }

  const composer = document.getElementById("composer");
  const input = document.getElementById("input");
  async function send() {
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    try { await api("/api/input", { text }); } catch { input.value = text; }
  }
  composer.addEventListener("submit", (ev) => { ev.preventDefault(); send(); });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); send(); }
  });

  const approvalsEl = document.getElementById("approvals");
  let approvalsKey = "";
  function renderApprovals(list) {
    const key = JSON.stringify(list);
    if (key === approvalsKey) return;
    approvalsKey = key;
    approvalsEl.replaceChildren(...list.map((p) => {
      const box = el("div", "approval");
      box.append(el("strong", "", p.agent + " chiede di " + p.title));
      if (p.detail) box.append(el("pre", "", p.detail));
      const answer = (value) => () => api("/api/approve", { id: p.id, answer: value }).catch(() => {});
      for (const [value, label, cls] of [["yes", "Sì", "yes"], ["no", "No", "no"], ["always", "Sì, sempre (sessione)", ""]]) {
        if (value === "always" && !p.allowAlways) continue;
        const button = el("button", cls, label);
        button.type = "button";
        button.addEventListener("click", answer(value));
        box.append(button);
      }
      return box;
    }));
    main.scrollTop = main.scrollHeight;
  }

  const netEl = document.getElementById("net");
  function renderNetwork(on) {
    netEl.textContent = "rete: " + (on ? "ON" : "off");
    netEl.className = "net" + (on ? " on" : "");
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function inline(text) {
    return esc(text)
      .replace(/\x60([^\x60]+)\x60/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }

  function esc(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function markdown(src) {
    const out = [];
    const lines = src.replace(/\r/g, "").split("\n");
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      const fence = l.match(/^\x60{3}(.*)$/);
      if (fence) {
        const code = [];
        for (i++; i < lines.length && !/^\x60{3}/.test(lines[i]); i++) code.push(lines[i]);
        i++;
        out.push("<pre><code>" + esc(code.join("\n")) + "</code></pre>");
        continue;
      }
      const h = l.match(/^(#{1,6})\s+(.*)$/);
      if (h) { out.push("<h" + h[1].length + ">" + inline(h[2]) + "</h" + h[1].length + ">"); i++; continue; }
      if (/^\s*([-*+]|\d+\.)\s+/.test(l)) {
        const ordered = /^\s*\d+\./.test(l);
        const items = [];
        for (; i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i]); i++) {
          items.push("<li>" + inline(lines[i].replace(/^\s*([-*+]|\d+\.)\s+/, "")) + "</li>");
        }
        out.push((ordered ? "<ol>" : "<ul>") + items.join("") + (ordered ? "</ol>" : "</ul>"));
        continue;
      }
      if (/^>\s?/.test(l)) {
        const quote = [];
        for (; i < lines.length && /^>\s?/.test(lines[i]); i++) quote.push(lines[i].replace(/^>\s?/, ""));
        out.push("<blockquote>" + inline(quote.join("\n")) + "</blockquote>");
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        const cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
        const head = cells(l);
        i += 2;
        const rows = [];
        for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) rows.push(cells(lines[i]));
        out.push("<table><thead><tr>" + head.map((c) => "<th>" + c + "</th>").join("") + "</tr></thead><tbody>" +
          rows.map((r) => "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>").join("") + "</tbody></table>");
        continue;
      }
      if (!l.trim()) { i++; continue; }
      const para = [];
      for (; i < lines.length && lines[i].trim() && !/^(\x60{3}|#{1,6}\s|>|\s*([-*+]|\d+\.)\s)/.test(lines[i]); i++) para.push(lines[i]);
      if (!para.length) { para.push(lines[i]); i++; }
      out.push("<p>" + inline(para.join("\n")) + "</p>");
    }
    return out.join("");
  }

  function clip(text, max) { return text.length > max ? text.slice(0, max) + "…" : text; }

  function agentCard(id, prompt, model) {
    if (agents.has(id)) return agents.get(id);
    agentsEl.querySelector(".empty")?.remove();
    const card = el("div", "card");
    const header = el("header");
    header.append(el("span", "", id));
    const badge = el("span", "badge running", "running");
    header.append(badge);
    const log = el("div", "log");
    card.append(header, el("div", "prompt", (model ? model + " · " : "") + clip(prompt || "", 160)), log);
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
    if (e.kind === "thinking") return setThinking(e.agent, e.text === "on");
    if (e.kind === "usage") return usage(e);
    if (e.kind === "spawn") return void agentCard(e.agent, e.text, e.to);
    if (e.kind === "approval") return line(e.agent === "main" ? main : agentCard(e.agent).log, "⚠ " + e.text);

    if (e.agent === "main") {
      if (e.kind === "user" || e.kind === "assistant" || e.kind === "command") {
        const stick = main.scrollTop + main.clientHeight >= main.scrollHeight - 80;
        const msg = el("div", "msg " + (e.kind === "command" ? "assistant" : e.kind));
        if (e.kind !== "user") { msg.classList.add("md"); msg.innerHTML = markdown(e.text); } else msg.textContent = e.text;
        main.append(msg);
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
      const body = await api("/api/events?since=" + since);
      if ((session && body.session !== session) || body.next < since) { location.reload(); return; }
      session = body.session;
      since = body.next;
      renderNetwork(body.network);
      renderApprovals(body.pending);
      body.events.forEach(handle);
    } catch (err) {
      if (err.message === "forbidden") {
        main.replaceChildren(el("p", "notice", "Token non valido: apri il link stampato da MIKROBO nel terminale."));
        return;
      }
    }
    setTimeout(poll, 700);
  }
  poll();
</script>
</body>
</html>`;
