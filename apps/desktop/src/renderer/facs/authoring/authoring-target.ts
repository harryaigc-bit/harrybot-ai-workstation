export type AuthoringTarget =
  | { readonly kind: 'new' }
  | { readonly kind: 'user'; readonly id: string }
  | { readonly kind: 'builtin'; readonly id: string };
export function encodeAuthoringTarget(target: AuthoringTarget): string {
  switch (target.kind) {
    case 'new':
      return 'new';
    case 'user':
      return `user:${target.id}`;
    case 'builtin':
      return `builtin:${target.id}`;
  }
}
export function decodeAuthoringTarget(itemId: string | null): AuthoringTarget {
  if (itemId !== null) {
    if (itemId.startsWith('user:') && itemId.length > 5)
      return { kind: 'user', id: itemId.slice(5) };
    if (itemId.startsWith('builtin:') && itemId.length > 8)
      return { kind: 'builtin', id: itemId.slice(8) };
  }
  return { kind: 'new' };
}
