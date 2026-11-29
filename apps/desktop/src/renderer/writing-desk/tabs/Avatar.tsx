/** Letter avatar of the design (`.av`); the tone is derived from the id so it never changes. */
const TONES = ['t1', 't2', 't3', 't4', 't5'] as const;

function toneOf(id: string): (typeof TONES)[number] {
  const sum = [...id].reduce((total, char) => total + char.charCodeAt(0), 0);
  return TONES[sum % TONES.length] ?? 't2';
}

export function Avatar({
  id,
  name,
  size,
}: {
  readonly id: string;
  readonly name: string;
  readonly size?: 'md' | 'lg';
}): React.ReactElement {
  return (
    <span className={`av ${toneOf(id)}${size ? ` ${size}` : ''}`} aria-hidden="true">
      {[...name][0] ?? '?'}
    </span>
  );
}
