/**
 * Exports the rendered SVG of 角色关系图 with resolved CSS variable colors so it displays cleanly
 * outside the workstation stylesheet context.
 */
async function embedPortrait(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('无法读取角色头像');
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('无法导出角色头像'));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function exportGraphSvg(
  svgElement: SVGSVGElement,
  filename = '角色关系图.svg',
): Promise<void> {
  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  const host = svgElement.closest('.rg-pane') ?? document.documentElement;
  const computed = getComputedStyle(host);

  const vars = [
    '--rg-positive',
    '--rg-negative',
    '--rg-neutral',
    '--rg-faction-1',
    '--rg-faction-2',
    '--rg-faction-3',
    '--rg-faction-4',
    '--rg-faction-5',
    '--rg-faction-6',
    '--rg-stage',
    '--rg-node',
    '--rg-sphere-light',
    '--rg-sphere-dark',
    '--fg',
    '--fg-2',
    '--muted',
    '--card',
    '--border',
    '--accent',
    '--danger',
    '--fill',
  ];

  const varValues = new Map<string, string>();
  for (const name of vars) {
    const val = computed.getPropertyValue(name).trim();
    if (val) varValues.set(name, val);
  }

  const resolveVars = (input: string | null): string | null => {
    if (!input || !input.includes('var(')) return input;
    return input.replace(/var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,[^)]+)?\)/g, (full, vName: string) => {
      return varValues.get(vName) ?? full;
    });
  };

  for (const el of [clone, ...clone.querySelectorAll('*')]) {
    for (const attr of ['fill', 'stroke', 'stop-color', 'style']) {
      const val = el.getAttribute(attr);
      const next = resolveVars(val);
      if (next !== null && next !== val) el.setAttribute(attr, next);
    }
  }

  const stageBg = varValues.get('--rg-stage') ?? '#f7f8fa';
  const fgColor = varValues.get('--fg') ?? '#1e2430';
  clone.style.background = stageBg;
  await Promise.all(
    [...clone.querySelectorAll('image')].map(async (portrait) => {
      const url = portrait.getAttribute('href');
      if (url?.startsWith('blob:')) portrait.setAttribute('href', await embedPortrait(url));
    }),
  );

  const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.textContent = `
    text { font-family: "Microsoft YaHei UI", "PingFang SC", sans-serif; fill: ${fgColor}; }
    .rg-initial { font-size: 15px; font-weight: 650; }
    .rg-node-label { font-size: 13px; font-weight: 600; paint-order: stroke fill; stroke: ${stageBg}; stroke-width: 5px; stroke-linejoin: round; }
    .rg-edge-label { font-size: 11px; font-weight: 500; }
    .rg-node-disc { stroke: ${varValues.get('--accent') ?? '#0071e3'}; stroke-width: 1.5px; }
    .rg-edge-pill { fill: ${varValues.get('--card') ?? stageBg}; stroke: ${varValues.get('--border') ?? '#999'}; }
    .rg-faction-label { font-size: 12px; }
    .dim { opacity: 0.2; }
  `;
  clone.insertBefore(styleEl, clone.firstChild);

  const serializer = new XMLSerializer();
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${serializer.serializeToString(clone)}`;
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
