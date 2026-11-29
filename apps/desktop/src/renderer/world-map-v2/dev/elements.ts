export const element = <T extends HTMLElement>(id: string): T => {
  const e = document.getElementById(id);
  if (!e) throw new Error(id);
  return e as T;
};
export const select = (id: string): string => element<HTMLSelectElement>(id).value;
export const number = (id: string): number => Number(element<HTMLInputElement>(id).value);
