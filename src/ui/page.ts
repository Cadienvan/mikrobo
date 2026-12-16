export const PAGE = /* html */ String.raw`<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<title>MIKROBO</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root {
    color-scheme: light dark;
    --bg: #fbfbfa; --panel: #f3f3f1; --card: #fff; --fg: #1d1e20; --mut: #6c6f76; --line: #e0e0dc;
    --accent: #2c5fd5; --accent-soft: #e6edfc; --on-accent: #fff;
    --ok: #1a7f4b; --bad: #c23b3b; --bad-soft: #fbeaea; --warn: #9a6a00; --warn-soft: #fdf3dc;
    --mono: ui-monospace, Menlo, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #141517; --panel: #1a1b1e; --card: #222428; --fg: #e7e8ea; --mut: #959aa3; --line: #2e3136;
      --accent: #86a9ff; --accent-soft: #22304f; --on-accent: #101722;
      --ok: #4fc98a; --bad: #ff8080; --bad-soft: #3a2224; --warn: #e5b453; --warn-soft: #352c18;
    }
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  body { margin: 0; height: 100vh; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr); background: var(--bg); color: var(--fg); font: 14px/1.5 system-ui, sans-serif; }
  button, select { font: inherit; color: var(--fg); background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 4px 12px; }
  button { cursor: pointer; }
  button:hover { border-color: var(--mut); }
  button:disabled { opacity: .45; cursor: default; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  select { padding: 4px 6px; max-width: 100%; }
  code { font: 12.5px var(--mono); }
  h2 { margin: 0 0 12px; font-size: 13px; font-weight: 600; }

  .top { display: flex; align-items: center; gap: 12px; padding: 10px 20px; background: var(--panel); }
  .top h1 { margin: 0; font-size: 15px; letter-spacing: .06em; }
  .top .spacer { flex: 1; }
  #workspace { max-width: 28ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--accent); }
  .pill { display: inline-flex; align-items: center; gap: 6px; border-radius: 99px; font-size: 12px; font-weight: 600; }
  .pill::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
  .pill.on { color: var(--warn); border-color: var(--warn); }
  .pill.off { color: var(--mut); }
  #sid { font-size: 12px; color: var(--mut); }
  #ctx { display: flex; align-items: center; gap: 8px; color: var(--mut); font-size: 12px; font-variant-numeric: tabular-nums; }
  #ctx .bar { width: 90px; height: 6px; border-radius: 99px; background: var(--line); overflow: hidden; }
  #ctx .fill { height: 100%; width: 0; background: var(--accent); transition: width .3s; }
  .todo { display: flex; align-items: center; gap: 8px; color: var(--mut); font-size: 12px; font-variant-numeric: tabular-nums; }
  .todo .bar { width: 90px; height: 6px; border-radius: 99px; background: var(--line); overflow: hidden; }
  .todo .fill { height: 100%; width: 0; background: var(--ok); transition: width .3s; }
  .agent .todo { padding-top: 2px; }
  #ctx.high .fill { background: var(--warn); } #ctx.full .fill { background: var(--bad); }
  #offline { color: var(--bad); font-size: 12px; }

  #tabbar { display: flex; padding: 0 20px; background: var(--panel); border-bottom: 1px solid var(--line); }
  #tabs { display: flex; gap: 4px; min-width: 0; overflow-x: auto; }
  #tabs::-webkit-scrollbar { height: 8px; }
  #tabs::-webkit-scrollbar-thumb { background: var(--mut); border-radius: 99px; border: 2px solid var(--panel); }
  @supports not selector(::-webkit-scrollbar) { #tabs { scrollbar-width: thin; scrollbar-color: var(--mut) transparent; } }
  .tab { flex: none; width: 230px; padding: 7px 8px 8px 12px; border: 1px solid transparent; border-bottom: none; border-radius: 10px 10px 0 0; cursor: pointer; color: var(--mut); }
  .tab:hover { color: var(--fg); }
  .tab.active { background: var(--bg); border-color: var(--line); color: var(--fg); box-shadow: 0 1px 0 var(--bg); }
  .tab .line { display: flex; align-items: center; gap: 6px; min-height: 24px; }
  .tab .t { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tab.active .t { font-weight: 600; }
  .tab .busy { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); animation: pulse 1.2s ease-in-out infinite; flex: none; }
  .tab .badge { background: var(--warn-soft); color: var(--warn); border-radius: 99px; font-size: 11px; padding: 0 7px; font-weight: 700; }
  .tab .x { border: none; background: none; padding: 0 5px; color: inherit; }
  .tab .x:hover { color: var(--bad); }
  .chip { display: flex; align-items: center; gap: 6px; max-width: 100%; padding: 1px 8px; border-radius: 99px; font-size: 11.5px; color: var(--mut); background: transparent; }
  .chip:hover { color: var(--fg); }
  .chip .m { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chip .e { white-space: nowrap; }
  .tier { border-radius: 99px; padding: 0 7px; font-size: 11px; font-weight: 600; background: var(--accent-soft); color: var(--accent); white-space: nowrap; }
  .tier.custom { background: var(--line); color: var(--mut); }
  #newtab { flex: none; align-self: center; margin-left: 6px; padding: 3px 11px; }

  .layout { display: grid; grid-template-columns: minmax(0, 1fr) 340px; min-height: 0; }
  .chat { --gutter: max(24px, calc((100% - 840px) / 2)); display: flex; flex-direction: column; min-height: 0; }
  #main { flex: 1; overflow-y: auto; min-height: 0; padding: 20px var(--gutter) 8px; }
  aside { padding: 18px 16px; overflow-y: auto; background: var(--panel); border-left: 1px solid var(--line); }
  @media (max-width: 900px) {
    .layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
    aside { max-height: 30vh; border-left: none; border-top: 1px solid var(--line); }
    .top { flex-wrap: wrap; }
  }

  .row { display: flex; flex-direction: column; align-items: flex-start; margin: 10px 0 4px; }
  .row.user { align-items: flex-end; }
  .msg { max-width: 100%; padding: 10px 14px; border-radius: 14px; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--card); border: 1px solid var(--line); }
  .msg.md { white-space: normal; }
  .row.user .msg { max-width: 85%; background: var(--accent-soft); border-color: transparent; border-bottom-right-radius: 4px; }
  .row.assistant .msg { border-bottom-left-radius: 4px; }
  .row.command .msg { background: transparent; color: var(--mut); }
  .copy { border: none; background: none; padding: 1px 8px; color: var(--mut); font-size: 12px; opacity: 0; }
  .copy:hover { color: var(--fg); }
  .row:hover > .copy, .code-wrap:hover > .copy, .copy:focus-visible, .copy.done { opacity: 1; }
  .copy.done { color: var(--ok); }
  @media (hover: none) { .copy { opacity: 1; } }
  .code-wrap { position: relative; }
  .code-wrap > .copy { position: absolute; top: 5px; right: 5px; background: var(--card); border: 1px solid var(--line); }

  .md > :first-child { margin-top: 0; } .md > :last-child, .md > .code-wrap:last-child pre { margin-bottom: 0; }
  .md p, .md ul, .md ol, .md pre, .md table, .md blockquote { margin: 0 0 .7em; }
  .md ul, .md ol { padding-left: 1.5em; }
  .md p { white-space: pre-wrap; }
  .md h1, .md h2, .md h3, .md h4 { margin: .9em 0 .4em; line-height: 1.25; font-size: 1.1em; }
  .md code { background: var(--panel); padding: 1px 5px; border-radius: 4px; }
  .md pre { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; overflow-x: auto; white-space: pre; }
  .md pre code { background: none; padding: 0; }
  .md blockquote { border-left: 3px solid var(--line); padding-left: 12px; color: var(--mut); }
  .md table { display: block; overflow-x: auto; border-collapse: collapse; } .md th, .md td { border: 1px solid var(--line); padding: 4px 10px; }
  .md a { color: var(--accent); }

  details.tool { margin: 0 0 2px; font-size: 12.5px; }
  details.tool > summary { cursor: pointer; list-style: none; color: var(--mut); display: flex; gap: 8px; align-items: baseline; padding: 3px 8px; border-radius: 6px; }
  details.tool > summary::-webkit-details-marker { display: none; }
  details.tool > summary::before { content: "▸"; font-size: 10px; }
  details.tool[open] > summary::before { content: "▾"; }
  details.tool > summary:hover { background: var(--panel); color: var(--fg); }
  .tool-label { overflow-wrap: anywhere; }
  .tool-state { font-size: 11.5px; white-space: nowrap; }
  .tool-state.ok { color: var(--ok); } .tool-state.err { color: var(--bad); }
  .tool-body { margin: 4px 0 8px 22px; }
  .caption { color: var(--mut); font-size: 11.5px; margin: 6px 0 2px; }
  pre.code { margin: 0; padding: 8px 10px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; overflow: auto; max-height: 260px; white-space: pre-wrap; overflow-wrap: anywhere; }
  aside pre.code { background: var(--bg); }

  .thinking { color: var(--mut); font-size: 12.5px; margin: 8px; }
  .thinking::after { content: "."; animation: dots 1.2s steps(1) infinite; }
  @keyframes dots { 0% { content: "."; } 33% { content: ".."; } 66% { content: "..."; } }
  @keyframes pulse { 50% { opacity: .35; } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  .note { color: var(--mut); font-size: 12.5px; margin: 0 0 4px; padding-left: 8px; overflow-wrap: anywhere; }
  .empty { color: var(--mut); }
  .notice { color: var(--bad); }
  .welcome { margin: 18vh auto 0; max-width: 46ch; text-align: center; color: var(--mut); }
  .welcome strong { display: block; font-size: 18px; color: var(--fg); margin-bottom: 4px; }

  #asks { flex: none; padding: 0 var(--gutter); max-height: 45vh; overflow-y: auto; }
  .approval { border: 1px solid var(--warn); background: var(--warn-soft); border-radius: 12px; padding: 10px 12px; margin: 8px 0 0; }
  .approval pre.code { margin: 6px 0 8px; max-height: 160px; }
  .approval button { margin-right: 6px; }
  .approval button.yes { border-color: var(--ok); color: var(--ok); } .approval button.no { border-color: var(--bad); color: var(--bad); }
  .question { border: 1px solid var(--accent); background: var(--accent-soft); border-radius: 12px; padding: 10px 12px; margin: 8px 0 0; }
  .question .who { font-size: 12px; font-weight: 600; color: var(--accent); margin-bottom: 2px; }
  .question .md { overflow-wrap: anywhere; }
  .question .choices { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .question .choices button { text-align: left; max-width: 100%; overflow-wrap: anywhere; }
  .question .choices .rec { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 600; }
  .question .rec small { font-weight: 400; margin-left: 6px; }
  .question .reason { font-size: 12.5px; margin-top: 4px; }
  .question .foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; margin-top: 6px; color: var(--mut); font-size: 12px; }
  .question .rest { border: none; background: none; padding: 0; color: var(--mut); text-decoration: underline; text-underline-offset: 2px; }
  .question .rest:hover { color: var(--fg); }
  #accept-all { margin-top: 8px; }
  .question form { display: flex; gap: 6px; margin-top: 8px; }
  .question input { flex: 1; min-width: 0; font: inherit; color: var(--fg); background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 4px 10px; }
  .question.flash { outline: 2px solid var(--accent); outline-offset: 2px; }
  .author { color: var(--mut); font-size: 12px; margin: 0 4px 2px; }
  .agent .wait { margin-left: auto; padding: 0 8px; font-size: 12px; border-radius: 99px; color: var(--warn); border-color: var(--warn); background: var(--warn-soft); white-space: nowrap; }
  #notice { flex: none; display: flex; align-items: flex-start; gap: 8px; margin: 8px var(--gutter) 0; padding: 8px 8px 8px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel); }
  #notice.failed { border-color: var(--bad); background: var(--bad-soft); }
  #notice .md { flex: 1; min-width: 0; max-height: 40vh; overflow-y: auto; overflow-wrap: anywhere; }
  #notice > button { border: none; background: none; padding: 0 6px; }
  #queued { flex: none; padding: 0 var(--gutter); color: var(--mut); font-size: 12.5px; }
  #queued div { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 8px; }
  #composer { flex: none; display: flex; gap: 8px; align-items: flex-end; margin: 10px var(--gutter) 18px; padding: 8px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
  #composer:focus-within { border-color: var(--accent); }
  #composer textarea { flex: 1; min-width: 0; max-height: 40vh; font: inherit; padding: 5px 6px; border: none; outline: none; background: none; color: var(--fg); resize: none; }
  #composer textarea::placeholder { color: var(--mut); }
  #composer button { padding: 6px 16px; border-radius: 9px; font-weight: 600; }
  #composer button[type=submit] { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  #stop { color: var(--bad); border-color: var(--bad); background: none; }

  .agent { background: var(--card); border: 1px solid var(--line); border-radius: 10px; margin-bottom: 8px; }
  .agent > header { display: grid; gap: 4px; padding: 9px 12px; cursor: pointer; }
  .agent .line { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .agent .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mut); flex: none; }
  .agent.running .dot { background: var(--accent); animation: pulse 1.2s ease-in-out infinite; }
  .agent.finished .dot { background: var(--ok); }
  .agent.error .dot { background: var(--bad); }
  .agent .name { font: 600 12.5px var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .agent .state { margin-left: auto; color: var(--mut); font-size: 12px; white-space: nowrap; }
  .agent.error .state { color: var(--bad); }
  .agent .task, .agent .config { color: var(--mut); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .agent .reason { color: var(--bad); background: var(--bad-soft); border-radius: 6px; padding: 4px 8px; font-size: 12px; overflow-wrap: anywhere; }
  .agent .detail { display: none; padding: 0 12px 12px; }
  .agent.open .detail { display: block; }
  .agent .detail > button { margin-top: 8px; }
  .agent .log { max-height: 320px; overflow-y: auto; margin-top: 8px; }
  details.done > summary { cursor: pointer; color: var(--mut); font-size: 12.5px; margin: 14px 0 8px; font-weight: 600; }

  dialog, #picker { border: 1px solid var(--line); border-radius: 14px; background: var(--bg); color: var(--fg); box-shadow: 0 12px 40px rgba(0, 0, 0, .25); }
  dialog { padding: 18px 20px; width: min(680px, 92vw); max-height: 80vh; overflow-y: auto; }
  dialog::backdrop { background: rgba(0, 0, 0, .45); }
  dialog h3 { margin: 0 0 12px; font-size: 15px; }
  .dlg-foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 14px; color: var(--mut); font-size: 12px; }
  .sess { display: flex; gap: 10px; width: 100%; text-align: left; margin-bottom: 6px; padding: 8px 10px; }
  .sess .when { color: var(--mut); white-space: nowrap; }
  .sess.current { border-color: var(--accent); }
  .sched { border: 1px solid var(--line); border-radius: 10px; background: var(--card); padding: 10px 12px; margin-bottom: 8px; }
  .sched .line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
  .sched .status { font-size: 12px; font-weight: 600; color: var(--mut); }
  .sched .status.active { color: var(--ok); } .sched .status.running { color: var(--accent); }
  .sched .meta { color: var(--mut); font-size: 12px; margin: 4px 0; overflow-wrap: anywhere; }
  .sched details > summary { cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sched form { display: flex; gap: 6px; }
  .sched input { width: 21ch; font: 12.5px var(--mono); color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 4px 8px; }
  .sched button.danger { color: var(--bad); border-color: var(--bad); }
  .sched .actions { margin-top: 8px; }
  .run { border-top: 1px solid var(--line); margin-top: 8px; padding-top: 8px; }
  .run .md { margin: 8px 0; max-height: 40vh; overflow-y: auto; overflow-wrap: anywhere; }
  #sched-error { color: var(--bad); }
  table.cfg { width: 100%; border-collapse: collapse; }
  table.cfg td, table.cfg th { padding: 6px 4px; text-align: left; font-size: 13px; }
  table.cfg th { color: var(--mut); font-weight: 600; font-size: 12px; }
  select.bad { border-color: var(--bad); color: var(--bad); }

  #picker { position: fixed; margin: 0; padding: 14px; width: min(320px, 94vw); }
  #picker h3 { margin: 0 0 8px; font-size: 13px; }
  #picker label { display: block; margin-top: 12px; color: var(--mut); font-size: 12px; }
  #picker select { display: block; width: 100%; margin-top: 4px; }
  #picker .preset { display: flex; align-items: center; gap: 8px; width: 100%; margin-bottom: 4px; text-align: left; padding: 6px 8px; }
  #picker .preset.current { border-color: var(--accent); }
  #picker .preset .d { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
  #picker .preset .issue { margin-left: auto; color: var(--bad); font-size: 11.5px; white-space: nowrap; }
  #picker .error { margin: 10px 0 0; color: var(--bad); font-size: 12px; }
</style>
</head>
<body>
<div class="top">
  <h1>MIKROBO</h1>
  <span id="workspace"></span>
  <button id="sid" title="Copia l'ID della sessione">sessione <code id="sidv">…</code></button>
  <div id="todoMain" class="todo" hidden><div class="bar"><div class="fill"></div></div><span></span></div>
  <div id="ctx"><div class="bar"><div class="fill"></div></div><span></span></div>
  <span id="offline" role="status" hidden>Connessione persa, riprovo…</span>
  <span class="spacer"></span>
  <button id="net" class="pill off" title="Accesso a internet per bash e run_code (clic per cambiare). Non riguarda web_fetch, che chiede l'approvazione per dominio, né i modelli cloud"></button>
  <button id="btn-models" title="Modello ed effort per questa tab e per i tre tier">Modelli</button>
  <button id="btn-schedules" title="Prompt pianificati: stato, cadenza ed esecuzioni">Schedule</button>
  <button id="btn-history" title="Sessioni precedenti">Storico</button>
</div>
<nav id="tabbar"><div id="tabs"></div><button id="newtab" title="Nuova conversazione in parallelo">+</button></nav>
<div class="layout">
  <section class="chat">
    <div id="main"></div>
    <div id="asks"><button id="accept-all" hidden></button><div id="questions"></div><div id="approvals"></div></div>
    <div id="notice" role="status" hidden><div class="md"></div><button type="button" title="Chiudi l'avviso" aria-label="Chiudi l'avviso">×</button></div>
    <div id="queued"></div>
    <form id="composer"><textarea id="input" rows="1" placeholder="Scrivi un messaggio o /comando (/help). Invio per inviare, Maiusc+Invio per andare a capo"></textarea><button type="button" id="stop" title="Interrompe la risposta in corso; i sub-agent continuano" hidden>Stop</button><button type="submit">Invia</button></form>
  </section>
  <aside>
    <h2>Agenti</h2>
    <div id="active"><p class="empty">Nessun agente attivo</p></div>
    <details class="done" id="done" hidden><summary>Completati (<span id="doneCount">0</span>)</summary><div id="doneList"></div></details>
  </aside>
</div>

<dialog id="dlg-history">
  <h3>Storico sessioni</h3>
  <div id="sessions"></div>
  <div class="dlg-foot"><span>Da chat: /session [id|new], /tabs</span><span><button id="new-session">Nuova sessione</button> <button class="close">Chiudi</button></span></div>
</dialog>

<dialog id="dlg-schedules">
  <h3>Schedule</h3>
  <p id="sched-error" role="alert" hidden></p>
  <div id="schedules"></div>
  <div class="dlg-foot"><span>Da chat: /schedule (dettagli con /help)</span><button class="close">Chiudi</button></div>
</dialog>

<dialog id="dlg-models">
  <h3>Modelli ed effort</h3>
  <table class="cfg"><thead><tr><th></th><th>Modello</th><th>Effort</th></tr></thead><tbody id="cfg"></tbody></table>
  <div class="dlg-foot"><span id="cfg-note">Le modifiche si applicano subito. Da chat: /model, /effort</span><button class="close">Chiudi</button></div>
</dialog>

<div id="picker" popover></div>

<script>
  const token = new URLSearchParams(location.search).get("token") || "";
  const main = document.getElementById("main");
  const activeEl = document.getElementById("active");
  const doneEl = document.getElementById("done");
  const doneList = document.getElementById("doneList");
  const agents = new Map();
  const calls = new Map();
  const thinkingEls = new Map();
  const totals = { input: 0, output: 0 };
  const FINISHED = ["finished", "error", "killed"];
  const partials = new Map();
  const STATUS_LABELS = { running: "al lavoro…", idle: "aspetta main", finished: "concluso", error: "errore", killed: "fermato" };
  const MESSAGE_TYPES = { question: " · domanda", result: " · risultato finale", error: " · errore", reopen: " · nuovo lavoro" };
  const ANSWER_VIA = { recommended: " · consigliata", auto: " · consigliata, in automatico" };
  let session = null;
  let replaying = false;
  let tab = location.hash.slice(1);
  let networkOn = false;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function clip(text, max) { text = String(text); return text.length > max ? text.slice(0, max) + "…" : text; }
  function atBottom(container) { return container.scrollTop + container.clientHeight >= container.scrollHeight - 80; }

  async function api(path, body) {
    path += (path.includes("?") ? "&" : "?") + "tab=" + encodeURIComponent(tab);
    const res = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: { "x-mikrobo-token": token, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 403) throw new Error("forbidden");
    return res.json();
  }

  function inline(text) {
    return esc(text)
      .replace(/\x60([^\x60]+)\x60/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }

  function esc(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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


  function copyButton(getText) {
    const b = el("button", "copy", "Copia");
    b.type = "button";
    b.addEventListener("click", async () => {
      const ok = await navigator.clipboard.writeText(getText()).then(() => true, () => false);
      b.textContent = ok ? "Copiato" : "Copia non riuscita";
      b.classList.toggle("done", ok);
      setTimeout(() => { b.textContent = "Copia"; b.classList.remove("done"); }, 1200);
    });
    return b;
  }

  function withCopy(pre) {
    const wrap = el("div", "code-wrap");
    pre.replaceWith(wrap);
    wrap.append(pre, copyButton(() => pre.textContent));
    return wrap;
  }

  function setMarkdown(node, text) {
    node.innerHTML = markdown(text);
    node.querySelectorAll("pre").forEach(withCopy);
  }

  function markdownRow(text) {
    const row = el("div", "row");
    const md = el("div", "md");
    setMarkdown(md, text);
    row.append(md, copyButton(() => text));
    return row;
  }

  function messageRow(kind, text) {
    const row = el("div", "row " + kind);
    const msg = el("div", "msg");
    if (kind === "user") msg.textContent = text;
    else { msg.classList.add("md"); setMarkdown(msg, text); }
    row.append(msg, copyButton(() => text));
    return row;
  }

  // Ogni output di codice sta in un blocco pre > code.
  function codeBlock(text, caption) {
    const box = el("div");
    if (caption) box.append(el("div", "caption", caption));
    const pre = el("pre", "code");
    pre.append(el("code", "", text));
    box.append(pre);
    withCopy(pre);
    return box;
  }

  function collapsible(label, cls) {
    const det = el("details", "tool " + (cls || ""));
    const sum = el("summary");
    const state = el("span", "tool-state");
    sum.append(el("span", "tool-label", label), state);
    const body = el("div", "tool-body");
    det.append(sum, body);
    return { det, body, state };
  }

  function describeTool(name, a) {
    switch (name) {
      case "edit_file": return a.old_text ? "Edit " + a.path : "Create " + a.path;
      case "write_file": return "Write " + a.path;
      case "delete_file": return "Delete " + a.path;
      case "read_file": return "Read " + a.path;
      case "search_files": return "Search " + clip(String(a.pattern || ""), 60) + (a.path ? " in " + a.path : "");
      case "list_files": return "List " + (a.path || ".");
      case "bash": return "Bash: " + clip(String(a.command || "").replace(/\s+/g, " "), 70);
      case "run_code": return "Run " + a.runner + " " + a.target;
      case "agent_spawn": return "Spawn agent" + (a.tier ? " (" + a.tier + ")" : "");
      case "agent_send": return "Message → " + a.to;
      case "agent_reopen": return "Riapre " + a.id;
      case "agent_kill": return "Stop " + a.id;
      case "agent_list": return "List agents";
      case "models_list": return "List models";
      case "web_fetch": return "Web: " + clip(String(a.url || ""), 90);
      case "question": return "Domanda: " + clip(String(a.text || ""), 90);
      case "sleep": return "Sleep " + a.seconds + "s";
      default: return name;
    }
  }

  function toolBody(name, a, body) {
    if (name === "edit_file") {
      if (a.old_text) body.append(codeBlock(a.old_text, "Sostituisce"), codeBlock(a.new_text, "Con"));
      else body.append(codeBlock(a.new_text, "Contenuto"));
    } else if (name === "write_file") body.append(codeBlock(a.content, "Contenuto"));
    else if (name === "bash") body.append(codeBlock(a.command, "Comando"));
    else if (Object.keys(a).length) body.append(codeBlock(JSON.stringify(a, null, 2), "Argomenti"));
  }

  function addTool(container, e) {
    const data = e.data || {};
    const args = data.args || {};
    const row = collapsible(data.call ? describeTool(e.text, args) : clip(e.text, 120));
    row.state.textContent = "in corso…";
    if (data.call) { toolBody(e.text, args, row.body); calls.set(e.agent + ":" + data.call, row); }
    else row.body.append(codeBlock(e.text));
    appendTo(container, row.det);
  }

  function addToolResult(e) {
    const data = e.data || {};
    const row = calls.get(e.agent + ":" + data.call);
    if (!row) return;
    row.state.textContent = data.error ? "errore" : "✓";
    row.state.className = "tool-state " + (data.error ? "err" : "ok");
    row.body.append(codeBlock(e.text, "Risultato"));
  }

  function appendTo(container, node) {
    const stick = !replaying && atBottom(container);
    const think = thinkingEls.get(container);
    container.insertBefore(node, think || null);
    if (stick) container.scrollTop = container.scrollHeight;
  }

  function note(container, text) { appendTo(container, el("p", "note", text)); }

  function noteRow(container, label, text) {
    const row = collapsible(label);
    row.body.append(markdownRow(text));
    appendTo(container, row.det);
  }

  function setThinking(agent, on) {
    const entry = agents.get(agent);
    if (agent !== "main" && !entry) return;
    const container = agent === "main" ? main : entry.log;
    if (!on) dropPartial(agent);
    thinkingEls.get(container)?.remove();
    thinkingEls.delete(container);
    if (entry) { entry.thinking = on; refreshAgent(entry); }
    if (!on) return;
    const node = el("p", "thinking", "thinking");
    appendTo(container, node);
    thinkingEls.set(container, node);
  }

  // Testo in arrivo: si ridisegna al massimo una volta per frame; l'evento "assistant" finale lo sostituisce.
  function addDelta(agent, text) {
    const entry = agents.get(agent);
    if (agent !== "main" && !entry) return;
    const container = agent === "main" ? main : entry.log;
    let partial = partials.get(agent);
    if (!partial) {
      const node = agent === "main" ? messageRow("assistant", "") : el("div", "md");
      const body = agent === "main" ? node.querySelector(".msg") : node;
      node.querySelector(".copy")?.remove();
      partial = { node, body, text: "", queued: false };
      partials.set(agent, partial);
      appendTo(container, node);
      const think = thinkingEls.get(container);
      if (think) think.hidden = true;
    }
    partial.text += text;
    if (partial.queued) return;
    partial.queued = true;
    requestAnimationFrame(() => {
      partial.queued = false;
      if (partials.get(agent) !== partial) return;
      const stick = atBottom(container);
      partial.body.innerHTML = markdown(partial.text);
      if (stick) container.scrollTop = container.scrollHeight;
    });
  }

  function dropPartial(agent) {
    partials.get(agent)?.node.remove();
    partials.delete(agent);
  }

  function usage(e) {
    totals.input += e.tokens.input;
    totals.output += e.tokens.output;
  }

  const ctxEl = document.getElementById("ctx");
  function renderContext(ctx) {
    const ratio = Math.min(ctx.used / ctx.total, 1);
    const n = (v) => v.toLocaleString("it-IT");
    ctxEl.className = ratio >= .95 ? "full" : ratio >= .8 ? "high" : "";
    ctxEl.querySelector(".fill").style.width = ratio * 100 + "%";
    ctxEl.querySelector("span").textContent = "contesto " + Math.round(ratio * 100) + "%";
    ctxEl.title = n(ctx.used) + " / " + n(ctx.total) + " token" + (ctx.estimated ? " (stima)" : "") +
      "\nTotale sessione, agenti inclusi: " + n(totals.input) + " in · " + n(totals.output) + " out";
  }

  const SYMBOLS = { pending: "[ ]", doing: "[~]", done: "[x]" };
  function renderTodo(box, items) {
    const done = items.filter((i) => i.status === "done").length;
    box.hidden = !items.length;
    box.querySelector(".fill").style.width = (items.length ? done / items.length * 100 : 0) + "%";
    box.querySelector("span").textContent = done + "/" + items.length;
    box.title = items.map((i) => SYMBOLS[i.status] + " " + i.text).join("\n");
  }
  const todoMain = document.getElementById("todoMain");

  function agentCard(id, prompt, config) {
    if (agents.has(id)) return agents.get(id);
    activeEl.querySelector(".empty")?.remove();
    const card = el("div", "agent running");
    const header = el("header");
    const line = el("div", "line");
    const state = el("span", "state");
    const wait = el("button", "wait");
    wait.hidden = true;
    wait.addEventListener("click", (ev) => { ev.stopPropagation(); showAsk(id); });
    line.append(el("span", "dot"), el("span", "name", id), state, wait);
    header.append(line);
    if (config) {
      const row = el("div", "line");
      if (config.tier) row.append(el("span", "tier", config.tier));
      const text = el("span", "config", config.model + " · effort " + (config.effort || "default"));
      text.title = text.textContent;
      row.append(text);
      header.append(row);
    }
    if (prompt) header.append(el("div", "task", clip(prompt.replace(/\s+/g, " "), 140)));
    const reason = el("div", "reason");
    reason.hidden = true;
    header.append(reason);
    const todo = el("div", "todo");
    todo.hidden = true;
    todo.append(el("div", "bar"), el("span"));
    todo.firstChild.append(el("div", "fill"));
    header.append(todo);
    const detail = el("div", "detail");
    const stop = el("button", "", "Ferma");
    stop.addEventListener("click", () => api("/api/agents/kill", { id }).catch(() => {}));
    const log = el("div", "log");
    detail.append(codeBlock(prompt || "", "Compito"), stop, log);
    card.append(header, detail);
    header.addEventListener("click", () => card.classList.toggle("open"));
    activeEl.prepend(card);
    const entry = { id, card, state, wait, reason, todo, stop, log, status: "running", thinking: false };
    agents.set(id, entry);
    return entry;
  }

  function refreshAgent(entry) {
    const done = FINISHED.includes(entry.status);
    entry.state.textContent = entry.status === "running" && entry.thinking ? "sta pensando…" : STATUS_LABELS[entry.status] || entry.status;
    entry.card.className = "agent " + entry.status + (entry.card.classList.contains("open") ? " open" : "");
    entry.stop.hidden = done;
    if (done && entry.card.parentElement !== doneList) {
      doneList.prepend(entry.card);
      doneEl.hidden = false;
      document.getElementById("doneCount").textContent = String(doneList.children.length);
      if (!activeEl.children.length) activeEl.append(el("p", "empty", "Nessun agente attivo"));
    } else if (!done && entry.card.parentElement === doneList) {
      activeEl.querySelector(".empty")?.remove();
      activeEl.prepend(entry.card);
      doneEl.hidden = !doneList.children.length;
      document.getElementById("doneCount").textContent = String(doneList.children.length);
    }
  }

  function handle(e) {
    if (e.kind === "thinking") return setThinking(e.agent, e.text === "on");
    if (e.kind === "usage") return usage(e);
    if (e.kind === "spawn") {
      const entry = agentCard(e.agent, e.text, { model: e.to || "", ...e.data });
      return void refreshAgent(entry);
    }
    if (e.kind === "todo") return renderTodo(e.agent === "main" ? todoMain : agentCard(e.agent).todo, e.data.items);
    if (e.kind === "tool_result") return addToolResult(e);
    if (e.kind === "config") return;
    if (e.kind === "answer") {
      main.querySelector(".welcome")?.remove();
      const asked = messageRow("assistant", e.data.question);
      asked.prepend(el("div", "author", e.agent + " ha chiesto"));
      const given = messageRow("user", e.text);
      given.prepend(el("div", "author", "Risposta a " + e.agent + (ANSWER_VIA[e.data.via] || "")));
      appendTo(main, asked);
      return appendTo(main, given);
    }

    const isMain = e.agent === "main";
    const entry = isMain ? null : agentCard(e.agent);
    const container = isMain ? main : entry.log;

    if (e.kind === "status") {
      entry.status = e.text;
      entry.reason.textContent = (e.data && e.data.reason) || "";
      entry.reason.hidden = !entry.reason.textContent;
      return void refreshAgent(entry);
    }
    if (e.kind === "approval") return note(container, "⚠ " + e.text);
    if (e.kind === "tool") return addTool(container, e);
    if (e.kind === "message") {
      const label = e.agent + " → " + e.to + (MESSAGE_TYPES[e.data && e.data.type] || "");
      noteRow(container, label, e.text);
      const peer = e.to === "main" ? main : (agents.get(e.to) || {}).log;
      if (peer && peer !== container) noteRow(peer, label, e.text);
      return;
    }

    if (isMain && (e.kind === "user" || e.kind === "assistant" || e.kind === "command")) {
      main.querySelector(".welcome")?.remove();
      return appendTo(main, messageRow(e.kind, e.text));
    }
    if (!isMain && e.kind === "assistant") {
      return appendTo(entry.log, markdownRow(e.text));
    }
  }

  const composer = document.getElementById("composer");
  const input = document.getElementById("input");
  async function send(text) {
    text = (text !== undefined ? text : input.value).trim();
    if (!text) return;
    if (text === input.value.trim()) input.value = "";
    fitInput();
    hideNotice();
    main.scrollTop = main.scrollHeight;
    const question = openQuestions.find((q) => q.agent === "main");
    const path = question && !text.startsWith("/") ? "/api/answer" : "/api/input";
    const restore = () => { if (!input.value) { input.value = text; fitInput(); } };
    const asked = tab;
    try {
      const res = await api(path, path === "/api/answer" ? { ids: [question.id], text } : { text });
      if (!res.notice || asked !== tab) return;
      showNotice(res.notice, res.failed);
      if (res.failed) restore();
    } catch { restore(); }
  }

  // Risposta di un comando che non entra nella conversazione: vive solo qui.
  const noticeEl = document.getElementById("notice");
  let noticeTimer = 0;
  function hideNotice() { clearTimeout(noticeTimer); noticeEl.hidden = true; }
  function showNotice(text, failed) {
    clearTimeout(noticeTimer);
    setMarkdown(noticeEl.querySelector(".md"), text);
    noticeEl.classList.toggle("failed", !!failed);
    noticeEl.hidden = false;
    if (failed || text.includes("\n")) return;
    const expire = () => {
      if (noticeEl.matches(":hover, :focus-within")) noticeTimer = setTimeout(expire, 2000);
      else hideNotice();
    };
    noticeTimer = setTimeout(expire, 12000);
  }
  noticeEl.querySelector("button").addEventListener("click", hideNotice);

  function fitInput() { input.style.height = "auto"; input.style.height = input.scrollHeight + "px"; }
  input.addEventListener("input", fitInput);
  const stopEl = document.getElementById("stop");
  stopEl.addEventListener("click", () => { stopEl.disabled = true; api("/api/stop", {}).catch(() => {}).finally(() => { stopEl.disabled = false; }); });
  composer.addEventListener("submit", (ev) => { ev.preventDefault(); send(); });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); send(); }
  });

  // Ogni domanda è un nodo a sé: l'arrivo di un'altra non cancella la risposta che si sta scrivendo.
  const questionsEl = document.getElementById("questions");
  const PLACEHOLDER = input.placeholder;
  let openQuestions = [];
  const acceptAll = document.getElementById("accept-all");
  acceptAll.addEventListener("click", () => api("/api/answer", { ids: openQuestions.map((q) => q.id), recommended: true }).catch(() => {}));
  function questionBox(q) {
    const box = el("div", "question");
    box.dataset.id = q.id;
    box.dataset.agent = q.agent;
    const text = el("div", "md");
    setMarkdown(text, q.text);
    box.append(el("div", "who", q.agent + " ti chiede"), text);
    const reply = (body) => api("/api/answer", { ids: [q.id], ...body }).catch(() => {});
    const choices = el("div", "choices");
    const rec = el("button", "rec", q.recommended);
    rec.append(el("small", "", "consigliata"));
    rec.addEventListener("click", () => reply({ recommended: true }));
    choices.append(rec);
    for (const option of q.options) {
      const b = el("button", "", option);
      b.addEventListener("click", () => reply({ text: option }));
      choices.append(b);
    }
    const form = el("form");
    const field = el("input");
    field.placeholder = "Scrivi un'altra risposta, o Invio per la consigliata";
    field.setAttribute("aria-label", "Risposta a " + q.agent);
    form.append(field, el("button", "", "Rispondi"));
    form.addEventListener("submit", (ev) => { ev.preventDefault(); reply(field.value.trim() ? { text: field.value } : { recommended: true }); });
    const foot = el("div", "foot");
    const rest = el("button", "rest", "Usa le consigliate fino a fine turno");
    rest.title = "Accetta questa e le prossime domande di " + q.agent + " in questo turno. Le approvazioni continuano a chiedere.";
    rest.addEventListener("click", () => reply({ recommended: true, restOfTurn: true }));
    foot.append(rest);
    if (q.agent === "main") foot.append(el("span", "", "Puoi rispondere anche dal campo in basso."));
    box.append(choices);
    if (q.reason) box.append(el("div", "reason", "Perché: " + q.reason));
    box.append(form, foot);
    return box;
  }
  function renderQuestions(list) {
    openQuestions = list;
    const ids = new Set(list.map((q) => String(q.id)));
    for (const node of [...questionsEl.children]) if (!ids.has(node.dataset.id)) node.remove();
    const shown = new Set([...questionsEl.children].map((n) => n.dataset.id));
    const added = list.filter((q) => !shown.has(String(q.id)));
    const stick = atBottom(main);
    questionsEl.append(...added.map(questionBox));
    if (added.length && stick) main.scrollTop = main.scrollHeight;
    acceptAll.hidden = list.length < 2;
    acceptAll.textContent = "Accetta tutte le consigliate (" + list.length + ")";
    input.placeholder = list.some((q) => q.agent === "main") ? "Rispondi alla domanda di main" : PLACEHOLDER;
  }

  function showAsk(agent) {
    const box = document.querySelector('#asks [data-agent="' + agent + '"]');
    if (!box) return;
    box.scrollIntoView({ block: "nearest" });
    box.classList.add("flash");
    setTimeout(() => box.classList.remove("flash"), 900);
    (box.querySelector("input") || box.querySelector("button"))?.focus({ preventScroll: true });
  }

  // La card dice che l'agente è fermo ad aspettare l'utente, e porta alla richiesta.
  function renderWaiting(questions, approvals) {
    const asking = new Set(questions.map((q) => q.agent));
    const approving = new Set(approvals.map((p) => p.agent));
    for (const entry of agents.values()) {
      const label = asking.has(entry.id) ? "aspetta una risposta" : approving.has(entry.id) ? "aspetta un'approvazione" : "";
      entry.wait.hidden = !label;
      entry.wait.textContent = label;
      entry.state.hidden = !!label;
    }
  }

  const approvalsEl = document.getElementById("approvals");
  let approvalsKey = "";
  function renderApprovals(list) {
    const key = JSON.stringify(list);
    if (key === approvalsKey) return;
    approvalsKey = key;
    approvalsEl.replaceChildren(...list.map((p) => {
      const box = el("div", "approval");
      box.dataset.agent = p.agent;
      box.append(el("strong", "", p.agent + " chiede di " + p.title));
      if (p.detail) box.append(codeBlock(p.detail));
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
    if (list.length) main.scrollTop = main.scrollHeight;
  }

  const workspaceEl = document.getElementById("workspace");
  function renderWorkspace(path) {
    const name = path.split("/").filter(Boolean).pop() || path;
    workspaceEl.textContent = name;
    workspaceEl.title = "Cartella di lavoro: " + path;
    document.title = name + " · MIKROBO";
  }

  const netEl = document.getElementById("net");
  function renderNetwork(on) {
    networkOn = on;
    netEl.textContent = on ? "rete comandi ON" : "rete comandi OFF";
    netEl.className = "pill " + (on ? "on" : "off");
  }
  netEl.addEventListener("click", () => api("/api/network", { on: !networkOn }).then((r) => renderNetwork(r.network)).catch(() => {}));

  document.getElementById("sid").addEventListener("click", () => {
    navigator.clipboard?.writeText(session || "");
    const v = document.getElementById("sidv");
    v.textContent = "copiato";
    setTimeout(() => { v.textContent = session; }, 900);
  });

  for (const dlg of document.querySelectorAll("dialog")) {
    dlg.querySelector(".close").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.close(); });
  }

  const dlgHistory = document.getElementById("dlg-history");
  document.getElementById("btn-history").addEventListener("click", async () => {
    const body = await api("/api/sessions");
    const list = document.getElementById("sessions");
    list.replaceChildren(...(body.sessions.length ? body.sessions.map((s) => {
      const b = el("button", "sess" + (s.id === body.current ? " current" : ""));
      b.append(el("code", "", s.id), el("span", "when", new Date(s.startedAt).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })), el("span", "", s.turns + " turni · " + s.preview + (s.openIn ? " (tab " + s.openIn + ")" : "")));
      b.addEventListener("click", () => { dlgHistory.close(); if (s.openIn && s.openIn !== tab) switchTab(s.openIn); else if (s.id !== body.current) send("/session " + s.id); });
      return b;
    }) : [el("p", "empty", "Nessuna sessione precedente.")]));
    dlgHistory.showModal();
  });
  document.getElementById("new-session").addEventListener("click", () => { dlgHistory.close(); send("/session new"); });

  const dlgSchedules = document.getElementById("dlg-schedules");
  const schedError = document.getElementById("sched-error");
  const SCHEDULE_STATUS = { active: "attivo", paused: "sospeso", done: "concluso" };
  const OUTCOMES = { ok: "ok", error: "errore", stopped: "interrotta", limit: "limite di passi", running: "in corso" };
  const when = (at) => new Date(at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "medium" });
  function schedFail(message) {
    schedError.innerHTML = inline(message || "");
    schedError.hidden = !message;
    if (message) schedError.scrollIntoView({ block: "nearest" });
  }

  async function callSchedules(path, body) {
    const res = await api(path, body).catch(() => ({ error: "server non raggiungibile" }));
    schedFail(res.error);
    return res.error ? null : res;
  }
  async function changeSchedule(body) {
    const res = await callSchedules("/api/schedules", body);
    if (res) renderSchedules(res.schedules);
  }

  function action(label, run, cls) {
    const b = el("button", cls || "", label);
    b.type = "button";
    b.addEventListener("click", () => run(b));
    return b;
  }

  function runRow(r) {
    const row = el("div", "run");
    const line = el("div", "line");
    const seconds = r.endedAt ? Math.round((r.endedAt - r.startedAt) / 1000) : null;
    line.append(el("strong", "", "#" + r.n), el("span", "", when(r.startedAt)), el("span", "status", OUTCOMES[r.outcome] + (seconds === null ? "" : " · " + seconds + "s")));
    if (r.session) line.append(action("Apri la sessione", async () => {
      const res = await callSchedules("/api/tabs/new", { session: r.session });
      if (res) { dlgSchedules.close(); switchTab(res.tab); }
    }));
    row.append(line);
    if (r.text) {
      const det = el("details");
      const body = el("div", "md");
      det.append(el("summary", "", clip(r.text.replace(/\s+/g, " "), 90)), body);
      det.addEventListener("toggle", () => { if (det.open && !body.childNodes.length) setMarkdown(body, r.text); });
      row.append(det);
    }
    return row;
  }

  function scheduleRow(s) {
    const box = el("div", "sched");
    const head = el("div", "line");
    head.append(el("code", "", s.id), el("span", "status " + (s.running ? "running" : s.status), SCHEDULE_STATUS[s.status] + (s.running ? ", in corso" : "")));
    if (s.autoDestroy) head.append(el("span", "tier custom", "auto-destroy"));
    if (s.reuseTab) head.append(el("span", "tier custom", "reuse-tab"));
    const meta = [];
    if (s.nextRunAt) meta.push("Prossima: " + when(s.nextRunAt));
    if (s.lastRun) meta.push("Ultima: " + when(s.lastRun.at) + ", " + OUTCOMES[s.lastRun.outcome]);
    if (!s.here) meta.push("Parte solo in " + s.workspace);
    const prompt = el("details");
    prompt.append(el("summary", "", clip(s.prompt.replace(/\s+/g, " "), 120)), codeBlock(s.prompt));

    const form = el("form");
    const field = el("input");
    field.value = s.cadence;
    field.setAttribute("aria-label", "Cadenza di " + s.id);
    form.append(field, el("button", "", "Cambia cadenza"));
    form.addEventListener("submit", (ev) => { ev.preventDefault(); changeSchedule({ action: "edit", id: s.id, cadence: field.value }); });

    const runs = el("div");
    const actions = el("div", "line actions");
    actions.append(form);
    if (s.status !== "done") {
      const paused = s.status === "paused";
      actions.append(action(paused ? "Riprendi" : "Sospendi", () => changeSchedule({ action: paused ? "resume" : "pause", id: s.id })));
    }
    actions.append(action("Esecuzioni", async () => {
      if (runs.childNodes.length) return runs.replaceChildren();
      const res = await callSchedules("/api/schedules/runs?id=" + encodeURIComponent(s.id));
      if (res) runs.replaceChildren(...(res.runs.length ? res.runs.map(runRow) : [el("p", "empty", "Nessuna esecuzione.")]));
    }));
    actions.append(action("Elimina", (b) => {
      if (b.classList.contains("danger")) return changeSchedule({ action: "delete", id: s.id });
      b.classList.add("danger");
      b.textContent = "Conferma: elimina anche le esecuzioni";
      setTimeout(() => { b.classList.remove("danger"); b.textContent = "Elimina"; }, 4000);
    }));
    box.append(head, el("div", "meta", meta.join(" · ")), prompt, actions, runs);
    return box;
  }

  function renderSchedules(list) {
    document.getElementById("schedules").replaceChildren(...(list.length ? list.map(scheduleRow)
      : [el("p", "empty", "Nessuno schedule. Creane uno dalla chat, per esempio: /schedule 0 9 * * 1-5 Riassumi le modifiche di ieri")]));
  }
  document.getElementById("btn-schedules").addEventListener("click", async () => {
    document.getElementById("schedules").replaceChildren();
    const res = await callSchedules("/api/schedules");
    if (res) renderSchedules(res.schedules);
    dlgSchedules.showModal();
  });

  const dlgModels = document.getElementById("dlg-models");
  const EFFORTS = [["default", "default"], ["off", "off"], ["low", "low"], ["medium", "medium"], ["high", "high"]];
  function select(options, value) {
    const s = el("select");
    for (const [v, label, disabled] of options) { const o = el("option", "", label); o.value = v; o.disabled = !!disabled; s.append(o); }
    s.value = value;
    return s;
  }

  function issueOf(cfg, name) {
    if (cfg.warning) return undefined;
    const model = cfg.models.find((m) => m.name === name);
    return model ? model.issue : "non installato";
  }

  // I modelli non utilizzabili restano visibili ma non selezionabili, con il motivo.
  function modelSelect(cfg, value, emptyLabel) {
    const options = cfg.models.map((m) => [m.name, m.issue ? m.name + " (" + m.issue + ")" : m.name, m.issue]);
    options.sort((a, b) => Number(!!a[2]) - Number(!!b[2]));
    if (value && !cfg.models.some((m) => m.name === value)) options.push([value, value + (cfg.warning ? "" : " (non installato)"), true]);
    if (!value) options.unshift(["", emptyLabel, true]);
    const s = select(options, value || "");
    if (value && issueOf(cfg, value)) { s.classList.add("bad"); s.title = "Da cambiare: " + issueOf(cfg, value); }
    return s;
  }

  function renderConfig(cfg) {
    if (cfg.warning) document.getElementById("cfg-note").textContent = cfg.warning;
    const rows = [["main", "Questa tab", cfg.main], ["high", "Tier high", cfg.tiers.high], ["medium", "Tier medium", cfg.tiers.medium], ["low", "Tier low", cfg.tiers.low]];
    const note = document.getElementById("cfg-note");
    document.getElementById("cfg").replaceChildren(...rows.map(([target, label, v]) => {
      const tr = el("tr");
      const modelSel = modelSelect(cfg, v.model, "(modello della tab)");
      const effortSel = select(EFFORTS, v.effort || "default");
      modelSel.setAttribute("aria-label", label + ": modello");
      effortSel.setAttribute("aria-label", label + ": effort");
      const save = async (patch) => {
        const res = await api("/api/config", { target, ...patch }).catch(() => ({ error: "server non raggiungibile" }));
        note.textContent = res.error ? "Errore: " + res.error : "Salvato: " + label;
        if (!res.error) renderConfig(res);
      };
      modelSel.addEventListener("change", () => save({ model: modelSel.value }));
      effortSel.addEventListener("change", () => save({ effort: effortSel.value }));
      const td = (node) => { const c = el("td"); c.append(node); return c; };
      tr.append(td(el("strong", "", label)), td(modelSel), td(effortSel));
      return tr;
    }));
  }
  document.getElementById("btn-models").addEventListener("click", async () => {
    document.getElementById("cfg-note").textContent = "Le modifiche si applicano subito. I tier valgono per tutte le tab.";
    renderConfig(await api("/api/config"));
    dlgModels.showModal();
  });

  const picker = document.getElementById("picker");
  function renderPicker(cfg, error) {
    const save = async (patch) => {
      const res = await api("/api/config", { target: "main", ...patch }).catch(() => ({ error: "server non raggiungibile" }));
      if (res.error) renderPicker(cfg, res.error); else renderPicker(res);
    };
    const presets = ["high", "medium", "low"].map((tier) => {
      const t = cfg.tiers[tier];
      const issue = t.model ? issueOf(cfg, t.model) : "non configurato";
      const b = el("button", "preset" + (cfg.main.tier === tier ? " current" : ""));
      b.append(el("span", "tier", tier), el("span", "d", t.model ? t.model + " · " + (t.effort || "default") : "—"));
      if (issue) { b.disabled = true; b.append(el("span", "issue", issue)); }
      b.addEventListener("click", () => save({ tier }));
      return b;
    });
    const modelSel = modelSelect(cfg, cfg.main.model, "");
    const effortSel = select(EFFORTS, cfg.main.effort || "default");
    modelSel.addEventListener("change", () => save({ model: modelSel.value }));
    effortSel.addEventListener("change", () => save({ effort: effortSel.value }));
    const field = (label, node) => { const l = el("label", "", label); l.append(node); return l; };
    const title = el("h3", "", "Modello di questa tab ");
    if (!cfg.main.tier) title.append(el("span", "tier custom", "custom"));
    picker.replaceChildren(title, ...presets, field("Modello", modelSel), field("Effort", effortSel));
    error = error || cfg.warning;
    if (error) picker.append(el("p", "error", error));
  }
  async function openPicker(rect) {
    const asked = tab;
    const cfg = await api("/api/config").catch(() => null);
    if (!cfg || asked !== tab) return;
    if (cfg.error) return;
    renderPicker(cfg);
    picker.style.top = rect.bottom + 6 + "px";
    picker.style.left = Math.max(8, Math.min(rect.left, innerWidth - 336)) + "px";
    picker.showPopover();
  }

  const tabsEl = document.getElementById("tabs");
  let tabsKey = "";
  let shownTab = null;
  document.getElementById("newtab").addEventListener("click", async () => { const r = await api("/api/tabs/new", {}); switchTab(r.tab); });
  tabsEl.addEventListener("wheel", (ev) => {
    if (tabsEl.scrollWidth <= tabsEl.clientWidth || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
    ev.preventDefault();
    tabsEl.scrollLeft += ev.deltaMode === WheelEvent.DOM_DELTA_LINE ? ev.deltaY * 30 : ev.deltaY;
  }, { passive: false });
  function renderTabs(list) {
    const key = tab + JSON.stringify(list);
    if (key === tabsKey) return;
    tabsKey = key;
    const scroll = tabsEl.scrollLeft;
    const focused = tabsEl.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    tabsEl.replaceChildren(...list.map((t) => {
      const b = el("div", "tab" + (t.id === tab ? " active" : ""));
      b.title = "sessione " + t.session + " · tab " + t.id;
      const line = el("div", "line");
      if (t.busy) line.append(el("span", "busy"));
      line.append(el("span", "t", t.title || "Nuova conversazione"));
      if (t.pending) line.append(el("span", "badge", String(t.pending)));
      if (list.length > 1) {
        const x = el("button", "x", "×");
        x.title = "Chiudi la tab";
        x.addEventListener("click", (ev) => { ev.stopPropagation(); api("/api/tabs/close", { id: t.id }).catch(() => {}); });
        line.append(x);
      }
      const chip = el("button", "chip");
      chip.dataset.key = "chip-" + t.id;
      chip.append(t.tier ? el("span", "tier", t.tier) : el("span", "tier custom", "custom"));
      chip.append(el("span", "m", t.model), el("span", "e", "· " + (t.effort || "default")));
      chip.title = (t.tier ? "tier " + t.tier : "custom: non corrisponde a nessun tier") + " · " + t.model + " · effort " + (t.effort || "default") + "\nClic per cambiare";
      chip.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const rect = chip.getBoundingClientRect();
        switchTab(t.id);
        openPicker(rect);
      });
      b.append(line, chip);
      b.addEventListener("click", () => switchTab(t.id));
      return b;
    }));
    tabsEl.scrollLeft = scroll;
    // Solo quando cambia la tab attiva: gli altri aggiornamenti non spostano la barra sotto le mani dell'utente.
    const active = tabsEl.querySelector(".active");
    if (active && shownTab !== tab) { shownTab = tab; active.scrollIntoView({ block: "nearest", inline: "nearest" }); }
    if (focused) tabsEl.querySelector('[data-key="' + focused + '"]')?.focus();
  }

  // Cambiare tab o sessione svuota la vista: il server rimanda gli eventi dall'inizio, sono nel file della sessione.
  function resetView() {
    main.replaceChildren();
    activeEl.replaceChildren(el("p", "empty", "Nessun agente attivo"));
    doneList.replaceChildren();
    doneEl.hidden = true;
    document.getElementById("doneCount").textContent = "0";
    agents.clear(); calls.clear(); thinkingEls.clear(); partials.clear();
    totals.input = 0; totals.output = 0;
    renderTodo(todoMain, []);
    approvalsKey = "";
    approvalsEl.replaceChildren();
    questionsEl.replaceChildren();
    openQuestions = [];
    session = null;
  }

  function switchTab(id) {
    if (id === tab) return;
    tab = id;
    location.hash = id;
    hideNotice();
    resetView();
    connect();
  }

  function welcome() {
    const box = el("div", "welcome");
    box.append(el("strong", "", "Cosa facciamo?"), "Scrivi un compito: MIKROBO lo divide tra i suoi agenti. Con /help vedi i comandi.");
    return box;
  }

  function onMessage(m) {
    if (m.type === "reset") {
      resetView();
      if (m.tab !== tab) { tab = m.tab; location.hash = tab; hideNotice(); }
      session = m.session;
      document.getElementById("sidv").textContent = session;
      replaying = true;
      try { m.events.forEach(handle); } finally { replaying = false; }
      // Se MIKROBO si è chiuso a metà lavoro, nel file restano agenti e "thinking" mai conclusi.
      if (!m.busy) setThinking("main", false);
      for (const entry of agents.values()) {
        if (FINISHED.includes(entry.status) || m.activeAgents.includes(entry.id)) continue;
        setThinking(entry.id, false);
        entry.status = "killed";
        refreshAgent(entry);
      }
      if (!main.children.length) main.append(welcome());
      for (const [agent, text] of Object.entries(m.partials)) addDelta(agent, text);
      main.scrollTop = main.scrollHeight;
    } else if (m.type === "state") {
      renderWorkspace(m.workspace);
      renderTabs(m.tabs);
      renderNetwork(m.network);
      renderContext(m.context);
      renderApprovals(m.pending);
      renderQuestions(m.questions);
      renderWaiting(m.questions, m.pending);
      document.getElementById("queued").replaceChildren(...m.queued.map((text) => el("div", "", "In coda: " + text)));
      const mine = m.tabs.find((t) => t.id === tab);
      stopEl.hidden = !(mine && mine.busy);
    } else if (m.type === "event") handle(m.event);
    else if (m.type === "delta") addDelta(m.agent, m.text);
  }

  // fetch invece di EventSource: solo così il token viaggia in un header e non nell'URL.
  const offlineEl = document.getElementById("offline");
  let connection = null;
  async function connect() {
    connection?.abort();
    const mine = connection = new AbortController();
    let lost = true;
    try {
      const res = await fetch("/api/stream?tab=" + encodeURIComponent(tab), { headers: { "x-mikrobo-token": token }, signal: mine.signal });
      if (res.status === 403) {
        main.replaceChildren(el("p", "notice", "Token non valido: apri il link stampato da MIKROBO nel terminale."));
        offlineEl.hidden = true;
        return;
      }
      if (!res.ok) throw new Error("stream non disponibile");
      offlineEl.hidden = true;
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (mine !== connection) return;
        if (done) break;
        const lines = (buffer + value).split("\n");
        buffer = lines.pop();
        for (const line of lines) onMessage(JSON.parse(line));
      }
      lost = false;
    } catch (err) {
      if (mine === connection) console.warn("stream", err);
    }
    if (mine !== connection) return;
    offlineEl.hidden = !lost;
    setTimeout(() => { if (mine === connection) connect(); }, lost ? 1000 : 100);
  }
  connect();
</script>
</body>
</html>`;
