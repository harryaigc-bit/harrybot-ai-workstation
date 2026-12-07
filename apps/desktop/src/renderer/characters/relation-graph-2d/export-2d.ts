import {
  edgeColor2D,
  placeEdgeLabel2D,
  type LabelRect2D,
  type RoutedEdge2D,
} from './edge-router-2d';
import type { FactionHull2D } from './hull-renderer-2d';
import type { Node2D, Point2D } from './layout-modes-2d';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const LEGEND_ITEMS: readonly {
  readonly label: string;
  readonly darkColor: string;
  readonly lightColor: string;
  readonly dashed?: boolean;
}[] = [
  { label: '正向', darkColor: '#34d399', lightColor: '#0f766e' },
  { label: '对立', darkColor: '#fb7185', lightColor: '#dc2626' },
  { label: '中性', darkColor: '#60a5fa', lightColor: '#2563eb' },
  { label: '暗线/隐秘', darkColor: '#a78bfa', lightColor: '#7c3aed', dashed: true },
];

export interface ExportRelationRow {
  readonly fromName: string;
  readonly toName: string;
  readonly label: string;
  readonly tone: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';
  readonly bidirectional: boolean;
  readonly isCovert: boolean;
}

export function exportCanvas2DPng(
  renderGraphBody: (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    exportBounds: { minX: number; minY: number; maxX: number; maxY: number },
  ) => void,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  title: string,
  darkTheme: boolean,
  stats?: {
    readonly nodeCount: number;
    readonly edgeCount: number;
    readonly relations?: readonly ExportRelationRow[];
  },
): void {
  const spanW = Math.max(600, bounds.maxX - bounds.minX);
  const spanH = Math.max(400, bounds.maxY - bounds.minY);
  const headerH = 58;
  // Render at >= ~1.0x world scale inside generous poster bounds so every pill label reads crisply
  const targetScale = Math.max(1.0, Math.min(1.65, 2200 / spanW));
  const width = Math.min(3200, Math.max(1440, Math.round(spanW * targetScale + 120)));
  const bodyH = Math.min(2200, Math.max(880, Math.round(spanH * targetScale + 120)));

  const relRows = stats?.relations ?? [];
  const maxShownRows = Math.min(relRows.length, 64);
  const cols = width >= 2000 ? 4 : 3;
  const gridRows = maxShownRows > 0 ? Math.ceil(maxShownRows / cols) : 0;
  const footerH = maxShownRows > 0 ? 52 + gridRows * 28 + 18 : 0;
  const height = headerH + bodyH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(2, 2);

  // Fill entire background first, then paint graph neatly below header bar
  ctx.fillStyle = darkTheme ? '#060a18' : '#f8f5ec';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(0, headerH);
  ctx.beginPath();
  ctx.rect(0, 0, width, bodyH);
  ctx.clip();
  renderGraphBody(ctx, width, bodyH, bounds);
  ctx.restore();

  // Header bar with title, stats & full color/line-style legend
  ctx.fillStyle = darkTheme ? 'rgba(9, 14, 32, 0.94)' : 'rgba(255, 253, 248, 0.96)';
  ctx.fillRect(0, 0, width, headerH);
  ctx.strokeStyle = darkTheme ? 'rgba(156, 186, 255, 0.22)' : 'rgba(15, 23, 42, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, headerH);
  ctx.lineTo(width, headerH);
  ctx.stroke();

  const subtitle = stats ? `（${stats.nodeCount} 位角色 · ${stats.edgeCount} 条关系）` : '';
  ctx.font = '600 17px "Microsoft YaHei UI", "PingFang SC", sans-serif';
  ctx.fillStyle = darkTheme ? '#f1f5ff' : '#1e293b';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${title || '人物关系图'} · 2D 关系星盘`, 24, headerH * 0.5);

  if (subtitle) {
    const titleW = ctx.measureText(`${title || '人物关系图'} · 2D 关系星盘`).width;
    ctx.font = '400 13px "Microsoft YaHei UI", "PingFang SC", sans-serif';
    ctx.fillStyle = darkTheme ? 'rgba(186, 204, 238, 0.78)' : '#64748b';
    ctx.fillText(subtitle, 32 + titleW, headerH * 0.5);
  }

  // Right-aligned Legend
  let cursorX = width - 24;
  ctx.font = '500 12.5px "Microsoft YaHei UI", "PingFang SC", sans-serif';
  for (let i = LEGEND_ITEMS.length - 1; i >= 0; i -= 1) {
    const item = LEGEND_ITEMS[i]!;
    const col = darkTheme ? item.darkColor : item.lightColor;
    const lw = ctx.measureText(item.label).width;
    ctx.fillStyle = darkTheme ? '#e2ebff' : '#334155';
    ctx.textAlign = 'right';
    ctx.fillText(item.label, cursorX, headerH * 0.5);
    cursorX -= lw + 8;

    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    if (item.dashed) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(cursorX - 18, headerH * 0.5);
    ctx.lineTo(cursorX, headerH * 0.5);
    ctx.stroke();
    ctx.restore();
    cursorX -= 36;
  }

  // Relationship Quick-Reference Index Footer (guaranteed legible table of every pair)
  if (footerH > 0) {
    const footY = headerH + bodyH;
    ctx.fillStyle = darkTheme ? 'rgba(9, 14, 32, 0.96)' : 'rgba(255, 253, 248, 0.97)';
    ctx.fillRect(0, footY, width, footerH);
    ctx.strokeStyle = darkTheme ? 'rgba(156, 186, 255, 0.22)' : 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.moveTo(0, footY);
    ctx.lineTo(width, footY);
    ctx.stroke();

    ctx.font = '600 13.5px "Microsoft YaHei UI", "PingFang SC", sans-serif';
    ctx.fillStyle = darkTheme ? '#e2ebff' : '#1e293b';
    ctx.textAlign = 'left';
    const indexTitle =
      relRows.length > maxShownRows
        ? `人物关系速查表（显示前 ${maxShownRows} / 共 ${relRows.length} 组）`
        : `人物关系速查表（共 ${relRows.length} 组）`;
    ctx.fillText(indexTitle, 24, footY + 24);

    const padX = 24;
    const colW = (width - padX * 2) / cols;
    ctx.font = '500 12px "Microsoft YaHei UI", "PingFang SC", sans-serif';
    for (let i = 0; i < maxShownRows; i += 1) {
      const row = relRows[i]!;
      const colIdx = i % cols;
      const rowIdx = Math.floor(i / cols);
      const rx = padX + colIdx * colW;
      const ry = footY + 54 + rowIdx * 28;
      const toneColor = edgeColor2D(row.tone, row.isCovert, darkTheme);

      ctx.beginPath();
      ctx.arc(rx + 6, ry, 4, 0, Math.PI * 2);
      ctx.fillStyle = toneColor;
      ctx.fill();

      const arrow = row.bidirectional ? ' ⇄ ' : ' → ';
      const entryText = `${row.fromName}${arrow}${row.toName}：${row.label}`;
      ctx.fillStyle = darkTheme ? '#dbe8ff' : '#1e293b';
      ctx.fillText(entryText, rx + 16, ry, colW - 24);
    }
  }

  canvas.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${title || 'character-graph'}-2d.png`);
  }, 'image/png');
}

function escXml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function exportGraph2DSvg(
  nodes: readonly Node2D[],
  positions: ReadonlyMap<string, Point2D>,
  routedEdges: readonly RoutedEdge2D[],
  hulls: readonly FactionHull2D[],
  title: string,
  darkTheme: boolean,
): void {
  let minX = -320;
  let minY = -240;
  let maxX = 320;
  let maxY = 240;
  for (const n of nodes) {
    const p = positions.get(n.id);
    if (!p) continue;
    minX = Math.min(minX, p.x - n.radius - 100);
    minY = Math.min(minY, p.y - n.radius - 95);
    maxX = Math.max(maxX, p.x + n.radius + 100);
    maxY = Math.max(maxY, p.y + n.radius + 95);
  }
  const w = Math.round(maxX - minX);
  const h = Math.round(maxY - minY);
  const bg = darkTheme ? '#060a18' : '#f8f5ec';
  const fg = darkTheme ? '#eef4ff' : '#1e293b';
  const pillBg = darkTheme ? '#090e20' : '#fffdf8';

  const defs = [
    { id: 'arrow-pos', color: darkTheme ? '#34d399' : '#0f766e' },
    { id: 'arrow-neg', color: darkTheme ? '#fb7185' : '#dc2626' },
    { id: 'arrow-neu', color: darkTheme ? '#60a5fa' : '#2563eb' },
    { id: 'arrow-cov', color: darkTheme ? '#a78bfa' : '#7c3aed' },
  ]
    .map(
      (m) =>
        `<marker id="${m.id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="${m.color}" />
    </marker>`,
    )
    .join('\n    ');

  const hullParts = hulls.map((hull) => {
    const poly = hull.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    return `<polygon points="${poly}" fill="${escXml(hull.color)}" fill-opacity="0.09" stroke="${escXml(hull.color)}" stroke-opacity="0.35" stroke-dasharray="6 4" stroke-width="1.5" />
    <text x="${hull.labelX.toFixed(1)}" y="${hull.labelY.toFixed(1)}" text-anchor="middle" font-size="12" font-weight="600" fill="${escXml(hull.color)}">【${escXml(hull.factionName)}】</text>`;
  });

  // Track occupied boxes in world space (SVG zoom = 1) so NO relationship pill drops or covers portraits
  const occupied: LabelRect2D[] = [];
  for (const n of nodes) {
    const p = positions.get(n.id);
    if (!p) continue;
    occupied.push({
      x: p.x,
      y: p.y,
      w: n.radius * 2 + 12,
      h: n.radius * 2 + 12,
      isNodeBox: true,
    });
    occupied.push({
      x: p.x,
      y: p.y + n.radius + 14,
      w: Math.max(48, n.name.length * 13 + 14),
      h: 20,
      isNodeBox: true,
    });
  }

  const edgeLines: string[] = [];
  const edgeCapsules: string[] = [];

  for (const item of routedEdges) {
    const color = edgeColor2D(item.edge.tone, item.isCovert, darkTheme);
    const markerId = item.isCovert
      ? 'arrow-cov'
      : item.edge.tone === 'POSITIVE'
        ? 'arrow-pos'
        : item.edge.tone === 'NEGATIVE'
          ? 'arrow-neg'
          : 'arrow-neu';
    const dash = item.isCovert ? ' stroke-dasharray="6 4"' : '';
    const d = `M ${item.startTrim.x.toFixed(1)} ${item.startTrim.y.toFixed(1)} Q ${item.cp.x.toFixed(1)} ${item.cp.y.toFixed(1)} ${item.endTrim.x.toFixed(1)} ${item.endTrim.y.toFixed(1)}`;
    const markers = item.bidirectional
      ? ` marker-start="url(#${markerId})" marker-end="url(#${markerId})"`
      : ` marker-end="url(#${markerId})"`;

    edgeLines.push(
      `<path d="${d}" fill="none" stroke="${bg}" stroke-width="5" stroke-opacity="0.82" />`,
      `<path d="${d}" fill="none" stroke="${color}" stroke-width="2"${dash}${markers} stroke-opacity="0.92" />`,
    );

    const charCount = Array.from(item.displayLabel).length;
    const pillW = Math.max(44, charCount * 11.5 + 16);
    const pillH = 22;
    const placed = placeEdgeLabel2D(
      item,
      (wx, wy) => ({ x: wx, y: wy }),
      pillW,
      pillH,
      occupied,
      true,
    );
    if (placed) {
      if (placed.isOffset) {
        edgeCapsules.push(
          `<line x1="${placed.anchorX.toFixed(1)}" y1="${placed.anchorY.toFixed(1)}" x2="${placed.x.toFixed(1)}" y2="${placed.y.toFixed(1)}" stroke="${color}" stroke-width="1" stroke-opacity="0.45" />`,
        );
      }
      edgeCapsules.push(
        `<rect x="${(placed.x - pillW * 0.5).toFixed(1)}" y="${(placed.y - pillH * 0.5).toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH}" rx="11" fill="${pillBg}" fill-opacity="0.95" stroke="${color}" stroke-width="1.3" />`,
        `<text x="${placed.x.toFixed(1)}" y="${(placed.y + 4).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${fg}">${escXml(item.displayLabel)}</text>`,
      );
    }
  }

  const nodeParts = nodes.flatMap((n) => {
    const p = positions.get(n.id);
    if (!p) return [];
    const col = n.factionColor ?? (n.tier === 'CORE' ? '#eab308' : '#3b82f6');
    return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${n.radius}" fill="${darkTheme ? '#111a36' : '#ffffff'}" stroke="${escXml(col)}" stroke-width="${n.tier === 'CORE' ? 3 : 2}" />
    <text x="${p.x.toFixed(1)}" y="${(p.y + 4).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="700" fill="${fg}">${escXml(Array.from(n.name)[0] ?? '?')}</text>
    <text x="${p.x.toFixed(1)}" y="${(p.y + n.radius + 15).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="600" fill="${fg}">${escXml(n.name)}</text>`;
  });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${w} ${h}" style="background:${bg};font-family:'Microsoft YaHei UI','PingFang SC',sans-serif">
  <title>${escXml(title || '人物关系图')}</title>
  <defs>
    ${defs}
  </defs>
  ${hullParts.join('\n  ')}
  ${edgeLines.join('\n  ')}
  ${nodeParts.join('\n  ')}
  ${edgeCapsules.join('\n  ')}
  <text x="${(minX + 18).toFixed(1)}" y="${(minY + 26).toFixed(1)}" font-size="14" font-weight="700" fill="${fg}">${escXml(title || '人物关系图')}（${nodes.length} 位角色 · ${routedEdges.length} 条关系）</text>
</svg>`;
  downloadBlob(
    new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }),
    `${title || 'character-graph'}-2d.svg`,
  );
}
