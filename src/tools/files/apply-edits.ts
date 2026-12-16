// Sostituisce ogni old con il suo new, nell'ordine dato e sul testo già modificato dalle precedenti.
// Ogni old deve comparire una volta sola nel momento in cui viene applicato; se una fallisce non si applica nulla.
export function applyEdits(text: string, olds: string[], news: string[], path: string): string {
  if (olds.length !== news.length) throw new Error("old_texts e new_texts devono avere lo stesso numero di voci");
  if (!olds.length) throw new Error("Nessuna modifica da applicare");
  const multi = olds.length > 1;
  let result = text;
  olds.forEach((old, i) => {
    const where = multi ? ` (modifica ${i + 1} di ${olds.length})` : "";
    if (old === "") throw new Error(`old_text vuoto${where}: per creare un file usa old_text vuoto da solo`);
    const index = result.indexOf(old);
    if (index === -1) throw new Error(`old_text non trovato in "${path}"${where}`);
    if (result.indexOf(old, index + 1) !== -1) {
      throw new Error(`old_text compare più volte in "${path}"${where}: aggiungi righe di contesto per renderlo univoco`);
    }
    result = result.slice(0, index) + news[i] + result.slice(index + old.length);
  });
  return result;
}
