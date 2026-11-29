/** SVG icon from the frozen design's icon table (24x24, stroke icons that inherit `currentColor`). */
import { createElement } from 'react';
import { ICON_NODES } from './icons.data';
import type { IconName } from './icons.data';

export interface IconProps {
  readonly name: IconName;
  readonly size?: number;
}

export function Icon({ name, size = 18 }: IconProps): React.ReactElement {
  return (
    <svg
      className="ic"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_NODES[name].map((node, index) =>
        createElement(node.tag, { key: index, ...toReactAttributes(node.attrs) }),
      )}
    </svg>
  );
}

/** Design icons use SVG attribute names; React needs camelCase for the few hyphenated ones. */
function toReactAttributes(attrs: Readonly<Record<string, string>>): Record<string, string> {
  const converted: Record<string, string> = {};
  for (const [key, value] of Object.entries(attrs)) {
    converted[key.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase())] = value;
  }
  return converted;
}
