/** Artistic physiological response, separate from the user's canonical AU values.
 * Coefficients are editable rig tuning, not measured physiological constants.
 */
export interface AUSides {
  left: number;
  right: number;
}
export interface FacialSimulationOptions {
  secondaryCoupling: boolean;
  symmetryLocked: boolean;
}
export const DEFAULT_FACIAL_SIMULATION: Readonly<FacialSimulationOptions> = {
  secondaryCoupling: true,
  symmetryLocked: true,
};
export const SECONDARY_RESPONSE = [
  { source: 'AU12', target: 'AU6', gain: 0.45, onset: 0.3, full: 0.5 },
  { source: 'AU12', target: 'AU7', gain: 0.35, onset: 0.3, full: 0.5 },
  { source: 'AU4', target: 'AU7', gain: 0.16, onset: 0.35, full: 0.75 },
  { source: 'AU6', target: 'AU7', gain: 0.38, onset: 0.2, full: 0.55 },
  { source: 'AU9', target: 'AU10', gain: 0.42, onset: 0.2, full: 0.6 },
  { source: 'AU9', target: 'AU4', gain: 0.25, onset: 0.3, full: 0.7 },
  { source: 'AU9', target: 'AU7', gain: 0.3, onset: 0.25, full: 0.65 },
  { source: 'AU10', target: 'AU9', gain: 0.3, onset: 0.35, full: 0.75 },
  { source: 'AU15', target: 'AU17', gain: 0.32, onset: 0.25, full: 0.65 },
  { source: 'AU2', target: 'AU5', gain: 0.26, onset: 0.35, full: 0.75 },
  { source: 'AU27', target: 'AU25', gain: 0.22, onset: 0.35, full: 0.75 },
] as const;
export const smoothRange = (low: number, high: number, value: number): number => {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

export function resolveFacialResponse(
  authored: Readonly<Record<string, Readonly<AUSides>>>,
  explicit: ReadonlySet<string>,
  bilateral: ReadonlySet<string>,
  options: Readonly<FacialSimulationOptions>,
): Record<string, AUSides> {
  const result = Object.fromEntries(
    Object.entries(authored).map(([id, value]) => [
      id,
      {
        left: smoothRange(0, 1, value.left),
        right: smoothRange(0, 1, value.right),
      },
    ]),
  );
  // Resolve tension before deriving secondary muscles. Canonical slider values
  // remain untouched; full eye closure always wins over the levator.
  for (const side of ['left', 'right'] as const) {
    const smile = result['AU12']?.[side] ?? 0,
      depress = result['AU15']?.[side] ?? 0;
    if (result['AU12']) result['AU12'][side] = smile * (1 - 0.75 * depress);
    if (result['AU15']) result['AU15'][side] = depress * (1 - 0.75 * smile);
    const opening = Math.max(result['AU26']?.[side] ?? 0, result['AU27']?.[side] ?? 0);
    for (const id of ['AU18', 'AU22']) if (result[id]) result[id][side] *= 1 - 0.75 * opening;
    const closure = Math.max(
      result['AU43']?.[side] ?? 0,
      result['AU45']?.[side] ?? 0,
      result['AU46']?.[side] ?? 0,
    );
    if (result['AU5']) result['AU5'][side] *= 1 - closure;
  }
  const derived = new Set<string>();
  if (options.secondaryCoupling)
    for (const rule of SECONDARY_RESPONSE) {
      // Explicit zero, unilateral edits and preview mutes remain authoritative.
      if (explicit.has(rule.target) || !result[rule.target]) continue;
      for (const side of ['left', 'right'] as const) {
        const source = authored[rule.source]?.[side] ?? 0;
        result[rule.target]![side] = Math.max(
          result[rule.target]![side],
          rule.gain *
            (result[rule.source]?.[side] ?? 0) *
            smoothRange(rule.onset, rule.full, source),
        );
      }
      if (bilateral.has(rule.source)) derived.add(rule.target);
    }
  // Deterministic 6% response difference: no frame-to-frame randomness, no drift,
  // no asymmetric closure gap. Explicit side commands retain their exact values.
  if (!options.symmetryLocked)
    for (const id of new Set([...bilateral, ...derived])) {
      if (!result[id] || ['AU43', 'AU45', 'AU46', 'AU26', 'AU27'].includes(id)) continue;
      const side = Number(id.slice(2)) % 2 === 0 ? 'right' : 'left';
      result[id]![side] *= 0.94;
    }
  return result;
}
