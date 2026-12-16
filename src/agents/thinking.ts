const FRAME_MS = 400;
const CLEAR_LINE = "\r\x1b[K";

let timer: NodeJS.Timeout | undefined;

// Chi stampa mentre lo spinner è visibile deve prima pulire la riga.
export function clearThinkingLine(): void {
  if (timer) process.stdout.write(CLEAR_LINE);
}

export function startThinking(): void {
  if (timer || !process.stdout.isTTY) return;
  let dots = 0;
  const draw = () => {
    dots = (dots % 3) + 1;
    process.stdout.write(`${CLEAR_LINE}\x1b[90mthinking${".".repeat(dots)}\x1b[0m`);
  };
  draw();
  timer = setInterval(draw, FRAME_MS);
}

export function stopThinking(): void {
  if (!timer) return;
  clearInterval(timer);
  process.stdout.write(CLEAR_LINE);
  timer = undefined;
}
