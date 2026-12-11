export interface IconNode {
  readonly tag: 'circle' | 'ellipse' | 'path' | 'rect';
  readonly attrs: Readonly<Record<string, string>>;
}
export const ICON_NODES = {
  prompt: [
    { tag: 'path', attrs: { d: 'M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z' } },
    { tag: 'path', attrs: { d: 'M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z' } },
  ],
  write: [
    { tag: 'path', attrs: { d: 'M4 20h4L19.5 8.5a2.1 2.1 0 000-3l-1-1a2.1 2.1 0 00-3 0L4 16z' } },
    { tag: 'path', attrs: { d: 'M13.5 6.5l4 4' } },
  ],
  user: [
    { tag: 'circle', attrs: { cx: '12', cy: '8', r: '3.6' } },
    { tag: 'path', attrs: { d: 'M4.5 20a7.5 7.5 0 0115 0' } },
  ],
  film: [
    { tag: 'rect', attrs: { x: '3.5', y: '4.5', width: '17', height: '15', rx: '2.5' } },
    {
      tag: 'path',
      attrs: { d: 'M8 4.5v15M16 4.5v15M3.5 9.5H8M3.5 14.5H8M16 9.5h4.5M16 14.5h4.5' },
    },
  ],
  db: [
    { tag: 'ellipse', attrs: { cx: '12', cy: '6', rx: '7.5', ry: '3' } },
    {
      tag: 'path',
      attrs: {
        d: 'M4.5 6v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6',
      },
    },
  ],
  gear: [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '3' } },
    {
      tag: 'path',
      attrs: {
        d: 'M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
      },
    },
  ],
  search: [
    { tag: 'circle', attrs: { cx: '11', cy: '11', r: '6.5' } },
    { tag: 'path', attrs: { d: 'M20 20l-4.2-4.2' } },
  ],
  chevR: [{ tag: 'path', attrs: { d: 'M9 5l7 7-7 7' } }],
  chevD: [{ tag: 'path', attrs: { d: 'M5 9l7 7 7-7' } }],
  chevL: [{ tag: 'path', attrs: { d: 'M15 5l-7 7 7 7' } }],
  plus: [{ tag: 'path', attrs: { d: 'M12 5v14M5 12h14' } }],
  minus: [{ tag: 'path', attrs: { d: 'M5 12h14' } }],
  trash: [{ tag: 'path', attrs: { d: 'M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6' } }],
  more: [
    { tag: 'circle', attrs: { cx: '5.5', cy: '12', r: '1.3', fill: 'currentColor' } },
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '1.3', fill: 'currentColor' } },
    { tag: 'circle', attrs: { cx: '18.5', cy: '12', r: '1.3', fill: 'currentColor' } },
  ],
  close: [{ tag: 'path', attrs: { d: 'M6 6l12 12M18 6L6 18' } }],
  max: [{ tag: 'rect', attrs: { x: '6', y: '6', width: '12', height: '12', rx: '1.5' } }],
  help: [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '9' } },
    { tag: 'path', attrs: { d: 'M9.5 9.6a2.6 2.6 0 015.1.5c0 1.7-2.6 2.1-2.6 3.8M12 17.3v.01' } },
  ],
  undo: [
    { tag: 'path', attrs: { d: 'M9 14L4 9l5-5' } },
    { tag: 'path', attrs: { d: 'M4 9h10a6 6 0 010 12h-3' } },
  ],
  redo: [
    { tag: 'path', attrs: { d: 'M15 14l5-5-5-5' } },
    { tag: 'path', attrs: { d: 'M20 9H10a6 6 0 000 12h3' } },
  ],
  comment: [
    {
      tag: 'path',
      attrs: {
        d: 'M4 5.5A1.5 1.5 0 015.5 4h13A1.5 1.5 0 0120 5.5v9a1.5 1.5 0 01-1.5 1.5H10l-4.5 4v-4A1.5 1.5 0 014 14.5z',
      },
    },
  ],
  history: [
    { tag: 'path', attrs: { d: 'M3.5 12a8.5 8.5 0 102.6-6.1L3.5 8.5' } },
    { tag: 'path', attrs: { d: 'M3.5 4v4.5H8M12 7.5V12l3 2' } },
  ],
  upload: [
    {
      tag: 'path',
      attrs: { d: 'M12 16V4M7 9l5-5 5 5M4.5 15v3.5A1.5 1.5 0 006 20h12a1.5 1.5 0 001.5-1.5V15' },
    },
  ],
  download: [{ tag: 'path', attrs: { d: 'M12 4v12M7 11l5 5 5-5M4.5 19.5h15' } }],
  play: [{ tag: 'path', attrs: { d: 'M8 5.5v13l11-6.5z', fill: 'currentColor' } }],
  pause: [
    { tag: 'rect', attrs: { x: '6.5', y: '5', width: '3.8', height: '14', rx: '1.2', fill: 'currentColor' } },
    { tag: 'rect', attrs: { x: '13.7', y: '5', width: '3.8', height: '14', rx: '1.2', fill: 'currentColor' } },
  ],
  skip: [
    { tag: 'path', attrs: { d: 'M5.5 6v12l9-6z', fill: 'currentColor' } },
    { tag: 'path', attrs: { d: 'M17.5 6v12' } },
  ],
  image: [
    { tag: 'rect', attrs: { x: '3.5', y: '4.5', width: '17', height: '15', rx: '2.5' } },
    { tag: 'circle', attrs: { cx: '9', cy: '10', r: '1.6' } },
    { tag: 'path', attrs: { d: 'M20.5 16l-5-5-8 8' } },
  ],
  audio: [
    { tag: 'path', attrs: { d: 'M9 18V6l10-2v12' } },
    { tag: 'circle', attrs: { cx: '6.5', cy: '18', r: '2.5' } },
    { tag: 'circle', attrs: { cx: '16.5', cy: '16', r: '2.5' } },
  ],
  video: [
    { tag: 'rect', attrs: { x: '3', y: '6', width: '13', height: '12', rx: '2.5' } },
    { tag: 'path', attrs: { d: 'M16 10.5l5-3v9l-5-3z' } },
  ],
  file: [
    {
      tag: 'path',
      attrs: { d: 'M6.5 3.5h7L18 8v12a.5.5 0 01-.5.5h-11A.5.5 0 016 20V4a.5.5 0 01.5-.5z' },
    },
    { tag: 'path', attrs: { d: 'M13.5 3.5V8H18' } },
  ],
  folder: [
    {
      tag: 'path',
      attrs: { d: 'M3.5 7.5a2 2 0 012-2h4l2 2.5h7a2 2 0 012 2v7.5a2 2 0 01-2 2h-13a2 2 0 01-2-2z' },
    },
  ],
  pin: [
    { tag: 'path', attrs: { d: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0c0 5.4-6.5 11-6.5 11z' } },
    { tag: 'circle', attrs: { cx: '12', cy: '10', r: '2.2' } },
  ],
  sync: [
    {
      tag: 'path',
      attrs: {
        d: 'M20 11a8 8 0 00-14.5-3.5L4 9.5M4 5v4.5h4.5M4 13a8 8 0 0014.5 3.5l1.5-2M20 19v-4.5h-4.5',
      },
    },
  ],
  copy: [
    { tag: 'rect', attrs: { x: '8.5', y: '8.5', width: '11', height: '11', rx: '2' } },
    { tag: 'path', attrs: { d: 'M15.5 8.5V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7.5a2 2 0 002 2h2.5' } },
  ],
  check: [{ tag: 'path', attrs: { d: 'M5 12.5l4.5 4.5L19 7.5' } }],
  grip: [
    { tag: 'circle', attrs: { cx: '9', cy: '6', r: '1.2', fill: 'currentColor' } },
    { tag: 'circle', attrs: { cx: '15', cy: '6', r: '1.2', fill: 'currentColor' } },
    { tag: 'circle', attrs: { cx: '9', cy: '12', r: '1.2', fill: 'currentColor' } },
    { tag: 'circle', attrs: { cx: '15', cy: '12', r: '1.2', fill: 'currentColor' } },
    { tag: 'circle', attrs: { cx: '9', cy: '18', r: '1.2', fill: 'currentColor' } },
    { tag: 'circle', attrs: { cx: '15', cy: '18', r: '1.2', fill: 'currentColor' } },
  ],
  sliders: [
    { tag: 'path', attrs: { d: 'M4 7h9M19 7h1M4 17h1M11 17h9' } },
    { tag: 'circle', attrs: { cx: '16', cy: '7', r: '2.2' } },
    { tag: 'circle', attrs: { cx: '8', cy: '17', r: '2.2' } },
  ],
  edit: [{ tag: 'path', attrs: { d: 'M4 20h4L19 9l-4-4L4 16z' } }],
  book: [
    { tag: 'path', attrs: { d: 'M5 4.5A1.5 1.5 0 016.5 3H19v15H6.5A1.5 1.5 0 005 19.5z' } },
    { tag: 'path', attrs: { d: 'M5 19.5A1.5 1.5 0 006.5 21H19v-3' } },
  ],
  clock: [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '9' } },
    { tag: 'path', attrs: { d: 'M12 7v5l3 2' } },
  ],
  window: [
    { tag: 'rect', attrs: { x: '3.5', y: '5', width: '17', height: '14', rx: '2.5' } },
    { tag: 'path', attrs: { d: 'M3.5 9h17' } },
  ],
  external: [
    {
      tag: 'path',
      attrs: {
        d: 'M14 4h6v6M20 4l-9 9M18 14v4.5a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 014 18.5v-11A1.5 1.5 0 015.5 6H10',
      },
    },
  ],
  layers: [
    { tag: 'path', attrs: { d: 'M12 4l9 5-9 5-9-5z' } },
    { tag: 'path', attrs: { d: 'M3 14l9 5 9-5' } },
  ],
  smile: [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '9' } },
    { tag: 'path', attrs: { d: 'M8.5 14.2a4 4 0 007 0M9 9.6v.01M15 9.6v.01' } },
  ],
  chat: [{ tag: 'path', attrs: { d: 'M4 5.5h16v10H9.5L5 19.5v-4H4z' } }],
  scene: [
    { tag: 'path', attrs: { d: 'M3.5 20V9.5L12 4.5l8.5 5V20z' } },
    { tag: 'path', attrs: { d: 'M9.5 20v-6h5v6' } },
  ],
  info: [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '9' } },
    { tag: 'path', attrs: { d: 'M12 11v5.5M12 7.7v.01' } },
  ],
  lock: [
    { tag: 'rect', attrs: { x: '5', y: '10.5', width: '14', height: '9.5', rx: '2.5' } },
    { tag: 'path', attrs: { d: 'M8.5 10.5V8a3.5 3.5 0 017 0v2.5' } },
  ],
  expand: [{ tag: 'path', attrs: { d: 'M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4' } }],
  list: [
    {
      tag: 'path',
      attrs: { d: 'M8.5 6.5H20M8.5 12H20M8.5 17.5H20M4 6.5h.01M4 12h.01M4 17.5h.01' },
    },
  ],
  users: [
    { tag: 'circle', attrs: { cx: '9', cy: '8.5', r: '3.2' } },
    {
      tag: 'path',
      attrs: {
        d: 'M2.8 19.5a6.2 6.2 0 0112.4 0M16 5.6a3.2 3.2 0 010 5.8M18.5 14.6a6.2 6.2 0 012.7 4.9',
      },
    },
  ],
  globe: [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '9' } },
    {
      tag: 'path',
      attrs: {
        d: 'M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z',
      },
    },
  ],
  chart: [{ tag: 'path', attrs: { d: 'M4 19.5h16M6.5 16V11M12 16V6M17.5 16v-3.5' } }],
  star: [
    {
      tag: 'path',
      attrs: { d: 'M12 4l2.4 5 5.4.7-4 3.7 1 5.4L12 16.3 7.2 18.8l1-5.4-4-3.7 5.4-.7z' },
    },
  ],
  starFill: [
    {
      tag: 'path',
      attrs: { d: 'M12 4l2.4 5 5.4.7-4 3.7 1 5.4L12 16.3 7.2 18.8l1-5.4-4-3.7 5.4-.7z', fill: 'currentColor' },
    },
  ],
  map: [
    { tag: 'path', attrs: { d: 'M9 4.5l-5.5 2v13l5.5-2 6 2 5.5-2v-13l-5.5 2z' } },
    { tag: 'path', attrs: { d: 'M9 4.5v13M15 6.5v13' } },
  ],
  cube: [
    { tag: 'path', attrs: { d: 'M12 3.5l8 4.5v8.5l-8 4.5-8-4.5V8z' } },
    { tag: 'path', attrs: { d: 'M4 8l8 4.5L20 8M12 12.5V21' } },
  ],
  share: [
    { tag: 'circle', attrs: { cx: '6', cy: '12', r: '2.4' } },
    { tag: 'circle', attrs: { cx: '18', cy: '6', r: '2.4' } },
    { tag: 'circle', attrs: { cx: '18', cy: '18', r: '2.4' } },
    { tag: 'path', attrs: { d: 'M8.1 10.9l7.8-3.8M8.1 13.1l7.8 3.8' } },
  ],
  workflow: [
    { tag: 'rect', attrs: { x: '3.5', y: '4', width: '6.5', height: '5.5', rx: '1.6' } },
    { tag: 'rect', attrs: { x: '14', y: '4', width: '6.5', height: '5.5', rx: '1.6' } },
    { tag: 'rect', attrs: { x: '8.75', y: '14.5', width: '6.5', height: '5.5', rx: '1.6' } },
    { tag: 'path', attrs: { d: 'M6.75 9.5v2.5h10.5V9.5M12 12v2.5' } },
  ],
  monitor: [
    { tag: 'rect', attrs: { x: '3.5', y: '4.5', width: '17', height: '12', rx: '2.5' } },
    { tag: 'path', attrs: { d: 'M8 20h8M12 16.5V20' } },
  ],
  alert: [
    { tag: 'path', attrs: { d: 'M12 4l9 15.5H3z' } },
    { tag: 'path', attrs: { d: 'M12 10v4M12 16.8v.01' } },
  ],
  arrowR: [{ tag: 'path', attrs: { d: 'M5 12h14M13 6l6 6-6 6' } }],
  sidebar: [
    { tag: 'rect', attrs: { x: '3.5', y: '4.5', width: '17', height: '15', rx: '2.5' } },
    { tag: 'path', attrs: { d: 'M9.5 4.5v15' } },
  ],
  refresh: [
    {
      tag: 'path',
      attrs: {
        d: 'M19.5 9A8 8 0 006 6.5L4 9M4 4.5V9h4.5M4.5 15A8 8 0 0018 17.5L20 15M20 19.5V15h-4.5',
      },
    },
  ],
  zap: [{ tag: 'path', attrs: { d: 'M13 2.5L4.5 13.5H12l-1 8 8.5-11H12l1-8z' } }],
} as const satisfies Record<string, readonly IconNode[]>;
export type IconName = keyof typeof ICON_NODES;
