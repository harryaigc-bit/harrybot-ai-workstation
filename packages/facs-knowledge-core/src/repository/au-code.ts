import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
export const AU_CODE_PATTERN = /^AU[1-9][0-9]*$/;
export function assertAuCodeQuery(code: string): void {
  if (!AU_CODE_PATTERN.test(code)) {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_INVALID_QUERY,
      'AU code must be in canonical form AU<n> without leading zeros (e.g. AU1, AU12)',
      { code: code.slice(0, 32) },
    );
  }
}
export function assertIdQuery(id: string, what: string): void {
  if (id.length === 0 || id.length > 128 || id.trim() !== id) {
    throw new HairuiboError(FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_INVALID_QUERY, `Invalid ${what}`, {
      length: id.length,
    });
  }
}
