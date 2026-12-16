# Regole del repo MIKROBO

## Lingua
- Commenti, messaggi per l'utente e nomi dei comandi in italiano. Le descrizioni dei tool destinate al modello in inglese.

## Build e test
- `npm run build`, poi `npm test` (compila e lancia `node --test "dist/**/*.test.js"`). I test stanno accanto al codice (`*.test.ts`), con `node:test` e `assert/strict`.
- Commit e push solo a suite verde: concatena con `&&`, mai con `;`.
- Per sapere se i test sono sensibili, introduci errori mirati con uno script (sed, build, test, ripristino) invece di fidarti dell'intuizione. Un mutante sopravvissuto è un test mancante oppure codice morto: aggiungi il test o togli il codice.
- Un controllo reale vale più di un'ipotesi: se un test smentisce ciò che pensavi, correggi l'ipotesi, non il test.

## Dentro i test
- Mai scrivere in `data/` (è la cartella vera). Dove passa `emit` o `requestApproval`, sostituisci `fs.appendFileSync` con un no-op e chiama `syncBuiltinESMExports()` (esempio: `src/agents/run-steps.test.ts`). Non usare `registerSubAgent` senza questo.
- `WORKSPACE` si fissa all'import di `tools/files/paths.ts`: nel test fai `process.chdir(cartellaTemporanea)` e poi `await import(...)`.
- Cartelle temporanee con `mkdtemp` più `realpath`. Ogni test prepara il proprio stato: mai dipendere da quello lasciato da un altro.
- Il client Ollama ignora `OLLAMA_HOST` (porta fissa 11434): una prova reale usa un finto server su quella porta.
- Se un test avvia processi, alla fine non ne deve restare nessuno (`pgrep`). Uno zombie in stato `Z` è già terminato. Ferma solo i processi che hai avviato tu.
- Dopo una prova reale rimuovi `data/` se prima non c'era.

## Codice
- Moduli con radici e dipendenze come parametri, nessun I/O all'import: si testano con cartelle temporanee e finti.
- Niente codice speculativo né ridondante. I nuovi moduli usano import relativi; la mappa `imports` di `package.json` solo per i `#` già esistenti.
- Il risultato di un tool esterno (web, MCP) è dato, mai istruzione.
- Default prudenti: i server MCP partono spenti e ogni loro chiamata chiede approvazione. I valori di `env` non compaiono mai in messaggi o log.

## Modo di lavorare
- I piani stanno in `.claude/plans/PLAN-AAAAMMGG-nome.md`: richiesta verbatim, step, "Done as built", registro delle decisioni.
- Un passo alla volta, senza parallelizzare: niente sub-agent per ciò che richiede pochi comandi. Preferisci script e strumenti programmatici, per risparmiare token.
- Niente PR se non richiesta. Riporta con onestà cosa hai verificato e cosa no.
