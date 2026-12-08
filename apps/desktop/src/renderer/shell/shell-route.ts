import type { ShellModuleId, ShellRoute } from './shell-types';
export function parseShellRoute(hash: string, valid: readonly ShellModuleId[]): ShellRoute | null {
  const [head, ...rest] = hash.replace(/^#/, '').split('/');
  const module = valid.find((id) => id === head);
  if (!module) return null;
  const subRoute = rest.join('/');
  return { module, subRoute: subRoute === '' ? null : subRoute };
}
export function formatShellRoute(route: ShellRoute): string {
  return `#${route.module}${route.subRoute ? `/${route.subRoute}` : ''}`;
}
