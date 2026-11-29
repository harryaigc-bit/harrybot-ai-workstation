/** Small shared pieces of the world-map UI: icons, an editor-state hook, a data-URL thumbnail, form atoms. */
import { useMemo, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { WorldEditor } from './editor/WorldEditor';
import type { EditorState } from './editor/types';

/** The design's world-map icon set (24×24 stroke icons). Static markup only. */
const WI = {
  select: '<path d="M5 3l6 16 2.4-6.6L20 10z"/>',
  pan: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  move: '<path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>',
  sparkles:
    '<path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8zM5 17l.9 2.1L8 20l-2.1.9L5 23l-.9-2.1L2 20l2.1-.9zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  sunset: '<path d="M17 18a5 5 0 0 0-10 0M12 9V2M4.2 10.2l1.4 1.4M2 18h2M20 18h2M18.4 11.6l1.4-1.4M2 22h20"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1.5"/>',
  camera: '<path d="M4 7h3l2-2h6l2 2h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z"/><circle cx="12" cy="13" r="3.5"/>',
  terrain: '<path d="M3 19l6-10 4 6 3-4 5 8z"/>',
  prec: '<circle cx="12" cy="12" r="6"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>',
  water: '<path d="M12 3c3 4 6 6.5 6 10a6 6 0 0 1-12 0c0-3.5 3-6 6-10z"/>',
  road: '<path d="M8 21L10 3M16 21L14 3M12 6v3M12 12v3M12 18v2"/>',
  build: '<path d="M5 21V8l7-4 7 4v13z"/><path d="M9 12h2M13 12h2M9 16h2M13 16h2"/>',
  object: '<path d="M12 21v-5M12 3l5 8h-3l4 6H6l4-6H7z"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  region: '<rect x="4" y="5" width="16" height="14" rx="1" stroke-dasharray="3 2"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff:
    '<path d="M3 3l18 18M10.6 6.2A9.6 9.6 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.8M6.5 7.6A17 17 0 0 0 2 12s4 7 10 7a9.8 9.8 0 0 0 4-.9"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-1.5"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  dock: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15 5v14"/>',
  tree: '<path d="M12 21v-5M12 3l5 8h-3l4 6H6l4-6H7z"/>',
  fence: '<path d="M4 20V8M10 20V8M16 20V8M22 20V8M2 12h22M2 17h22"/>',
  obstacle: '<path d="M4 20h16l-2-9H6zM9 11V8h6v3"/>',
  furniture: '<path d="M4 18v-6a2 2 0 012-2h12a2 2 0 012 2v6M4 18h16M7 10V7h10v3"/>',
  model: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
} as const;

export type WmIconName = keyof typeof WI;

export function WmIcon({
  name,
  size = 18,
}: {
  name: WmIconName;
  size?: number;
}): React.ReactElement {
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
      dangerouslySetInnerHTML={{ __html: WI[name] }}
    />
  );
}

export function useEditorState(editor: WorldEditor): EditorState {
  return useSyncExternalStore(editor.subscribe, editor.getState);
}

function toDataUrl(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(binary)}`;
}

export function Thumb({ bytes }: { bytes: Uint8Array | null }): React.ReactElement {
  const url = useMemo(() => (bytes && bytes.length ? toDataUrl(bytes) : null), [bytes]);
  return url ? (
    <img className="wm-thumb" src={url} alt="" />
  ) : (
    <div className="wm-thumb" aria-hidden="true" />
  );
}

export function Seg<T extends string>({
  items,
  value,
  onChange,
  disabled,
}: {
  items: readonly { value: T; label: string; title?: string; disabled?: boolean; ctl?: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <div className="seg" role="group">
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={value === item.value}
          disabled={disabled || item.disabled}
          title={item.title}
          data-wm-ctl={item.ctl}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({
  id,
  label,
  min,
  max,
  step,
  value,
  unit,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
  onChange: (value: number) => void;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <div className="wm-row">
      <label htmlFor={id}>{label}</label>
      <input
        type="range"
        id={id}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output htmlFor={id}>
        {value}
        {unit ?? ''}
      </output>
    </div>
  );
}

/** Number input that keeps what the user typed until it is committed on change/blur. */
export function NumberField({
  id,
  value,
  onCommit,
  step,
  min,
  max,
  disabled,
  invalid,
  title,
}: {
  id?: string;
  value: number;
  onCommit: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  invalid?: boolean;
  title?: string;
}): React.ReactElement {
  return (
    <input
      key={`${id ?? ''}:${value}`}
      className="input"
      id={id}
      type="number"
      step={step}
      min={min}
      max={max}
      defaultValue={value}
      disabled={disabled}
      title={title}
      aria-invalid={invalid ? 'true' : undefined}
      onBlur={(event) => {
        const next = Number.parseFloat(event.target.value);
        if (Number.isFinite(next) && next !== value) onCommit(next);
        else event.target.value = String(value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

export function Note({
  warn,
  children,
}: {
  warn?: boolean;
  children: ReactNode;
}): React.ReactElement {
  return <div className={`wm-note${warn ? ' warn' : ''}`}>{children}</div>;
}

export function fmtLen(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${meters.toFixed(0)} m`;
}
