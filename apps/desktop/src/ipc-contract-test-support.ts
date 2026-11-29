/**
 * Shared, test-only helper for the IPC contract regression tests (preload and
 * main handler registration). It carries the one piece of knowledge that cannot
 * be derived from the contract itself: which contract domains are declared in
 * `IPC_CHANNELS` but intentionally have neither a Main handler nor a preload
 * method yet.
 *
 * Both contract tests require this list to match reality EXACTLY: a domain may
 * be exempt only while it is completely unimplemented on both sides, and the
 * entry must be deleted the moment its first handler or method lands. That is
 * what keeps the tests stable as the API grows — no total counts anywhere.
 */

/** `script` (screenplay editing) and `aiwriting` are declared in the contract only. */
export const CONTRACT_DOMAINS_WITHOUT_IMPLEMENTATION: readonly string[] = ['script', 'aiwriting'];

/** `hairuibo:<domain>:<action>` → `<domain>` */
export function domainOf(channel: string): string {
  return channel.split(':')[1] ?? '';
}

export interface ContractCoverage {
  /** Declared channels outside every exempt domain that are absent from `actual`. */
  readonly missing: readonly string[];
  /** Actual channels that the contract does not declare. */
  readonly undeclared: readonly string[];
  /** Actual channels that belong to a domain listed as unimplemented. */
  readonly inExemptDomain: readonly string[];
  /** Exempt domains that no longer have any declared channel (stale exemption). */
  readonly staleExemptions: readonly string[];
  /** Channels appearing more than once in `actual`. */
  readonly duplicates: readonly string[];
}

/** Compare the channels an implementation touches with the declared contract. */
export function compareWithContract(
  contractChannels: readonly string[],
  actual: readonly string[],
): ContractCoverage {
  const declared = new Set(contractChannels);
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const channel of actual) {
    if (seen.has(channel)) duplicates.push(channel);
    seen.add(channel);
  }
  const exempt = new Set(CONTRACT_DOMAINS_WITHOUT_IMPLEMENTATION);
  return {
    missing: contractChannels.filter(
      (channel) => !exempt.has(domainOf(channel)) && !seen.has(channel),
    ),
    undeclared: actual.filter((channel) => !declared.has(channel)),
    inExemptDomain: actual.filter((channel) => exempt.has(domainOf(channel))),
    staleExemptions: CONTRACT_DOMAINS_WITHOUT_IMPLEMENTATION.filter(
      (domain) => !contractChannels.some((channel) => domainOf(channel) === domain),
    ),
    duplicates,
  };
}
