async function blobUrlToDataUrl(url: string): Promise<string | null> {
  try {
    const resp = await fetch(url);
    const blob = await resp.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function buildStandaloneSvg(
  svgElement: SVGSVGElement,
  inlineImages: boolean,
): Promise<{ xml: string; width: number; height: number; bg: string }> {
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

  if (inlineImages) {
    const imgs = [...clone.querySelectorAll('image')];
    await Promise.all(
      imgs.map(async (img) => {
        const href = img.getAttribute('href') ?? img.getAttribute('xlink:href');
        if (href && href.startsWith('blob:')) {
          const dataUrl = await blobUrlToDataUrl(href);
          if (dataUrl) img.setAttribute('href', dataUrl);
          else img.remove();
        }
      }),
    );
  }

  const stageBg = varValues.get('--rg-stage') ?? '#f7f8fa';
  const cardBg = varValues.get('--card') ?? '#ffffff';
  const borderColor = varValues.get('--border') ?? '#d5dce6';
  const fgColor = varValues.get('--fg') ?? '#1e2430';

  const vb = svgElement.viewBox.baseVal;
  const rect = svgElement.getBoundingClientRect();
  const width = Math.max(1, Math.round(vb?.width || rect.width || 960));
  const height = Math.max(1, Math.round(vb?.height || rect.height || 540));

  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.style.background = stageBg;

  const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.textContent = `
    text { font-family: "Microsoft YaHei UI", "PingFang SC", sans-serif; fill: ${fgColor}; }
    .rg-initial { font-size: 15px; font-weight: 650; }
    .rg-node-label { font-size: 12.5px; font-weight: 600; paint-order: stroke fill; stroke: ${stageBg}; stroke-width: 4.5px; stroke-linejoin: round; }
    .rg-edge-pill { fill: ${cardBg}; fill-opacity: 0.96; stroke: ${borderColor}; stroke-width: 1px; }
    .rg-edge-label { font-size: 11px; font-weight: 550; }
    .rg-faction-hull { fill-opacity: 0.08; stroke-opacity: 0.4; stroke-width: 1.3px; }
    .rg-faction-hull-pill { fill: ${cardBg}; fill-opacity: 0.94; stroke-width: 1px; }
    .rg-faction-hull-label { font-size: 11.5px; font-weight: 650; }
    .dim { opacity: 0.16; }
  `;
  clone.insertBefore(styleEl, clone.firstChild);

  const serializer = new XMLSerializer();
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${serializer.serializeToString(clone)}`;
  return { xml, width, height, bg: stageBg };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports the rendered SVG of 角色关系图 with resolved CSS variables so it displays cleanly
 * outside the workstation stylesheet context.
 */
export async function exportGraphSvg(
  svgElement: SVGSVGElement,
  filename = '角色关系图.svg',
): Promise<void> {
  const { xml } = await buildStandaloneSvg(svgElement, true);
  downloadBlob(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }), filename);
}

/**
 * Renders the graph SVG onto a 2x hi-DPI canvas and downloads a crisp PNG image.
 */
export async function exportGraphPng(
  svgElement: SVGSVGElement,
  filename = '角色关系图.png',
  scale = 2,
): Promise<void> {
  const { xml, width, height, bg } = await buildStandaloneSvg(svgElement, true);
  const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('SVG 渲染 PNG 失败'));
      image.src = svgUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法初始化图像画布');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG 编码失败'));
      }, 'image/png');
    });
    downloadBlob(pngBlob, filename);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
