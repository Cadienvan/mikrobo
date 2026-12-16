// Token dell'ultima chiamata dell'agente principale: input = prompt completo (cronologia inclusa).
let last: { input: number; output: number } | undefined;

export const setLastUsage = (input: number, output: number): void => {
  last = { input, output };
};
export const getLastUsage = () => last;
export const resetLastUsage = (): void => {
  last = undefined;
};
