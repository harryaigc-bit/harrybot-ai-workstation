export const CONTRACT_DOMAINS_WITHOUT_IMPLEMENTATION: readonly string[] = ['script', 'aiwriting'];
export function domainOf(channel: string): string {
  return channel.split(':')[1] ?? '';
}
export interface ContractCoverage {
  readonly missing: readonly string[];
  readonly undeclared: readonly string[];
  readonly inExemptDomain: readonly string[];
  readonly staleExemptions: readonly string[];
  readonly duplicates: readonly string[];
}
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
