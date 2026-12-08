import { act } from 'react';
export const flush = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
  });
export async function settle(rounds = 4): Promise<void> {
  for (let round = 0; round < rounds; round += 1) await flush();
}
export function press(element: Element | null | undefined): Promise<void> {
  if (!element) throw new Error('element not found');
  return act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}
export function typeInto(element: Element | null | undefined, value: string): Promise<void> {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
    throw new Error('not an input');
  }
  const prototype =
    element instanceof HTMLInputElement
      ? HTMLInputElement.prototype
      : HTMLTextAreaElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  return act(async () => {
    setter?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
export function selectOption(element: Element | null | undefined, value: string): Promise<void> {
  if (!(element instanceof HTMLSelectElement)) throw new Error('not a select');
  return act(async () => {
    element.value = value;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
export function blur(element: Element | null | undefined): Promise<void> {
  if (!element) throw new Error('element not found');
  return act(async () => {
    element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}
export function byText(root: ParentNode, selector: string, text: string): Element | null {
  return (
    [...root.querySelectorAll(selector)].find((item) => item.textContent.includes(text)) ?? null
  );
}
