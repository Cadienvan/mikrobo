// Replaces each old with its new, in the given order and on the text already changed by the previous ones.
// Each old must appear exactly once when it is applied; if one fails nothing is applied.
export function applyEdits(text: string, olds: string[], news: string[], path: string): string {
  if (olds.length !== news.length) throw new Error("old_texts and new_texts must have the same number of entries");
  if (!olds.length) throw new Error("No edits to apply");
  const multi = olds.length > 1;
  let result = text;
  olds.forEach((old, i) => {
    const where = multi ? ` (edit ${i + 1} of ${olds.length})` : "";
    if (old === "") throw new Error(`empty old_text${where}: to create a file use an empty old_text on its own`);
    const index = result.indexOf(old);
    if (index === -1) throw new Error(`old_text not found in "${path}"${where}`);
    if (result.indexOf(old, index + 1) !== -1) {
      throw new Error(`old_text appears more than once in "${path}"${where}: add lines of context to make it unique`);
    }
    result = result.slice(0, index) + news[i] + result.slice(index + old.length);
  });
  return result;
}
