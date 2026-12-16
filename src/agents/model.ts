let current = process.env.OLLAMA_MODEL || "gemma4:e2b-mlx"; // Cambia in base alla tua RAM

export const getModel = (): string => current;
export const setModel = (name: string): void => {
  current = name;
};
