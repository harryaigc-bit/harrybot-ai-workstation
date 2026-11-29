import { describe, it, expect } from 'vitest';
import {
  ALL_ERROR_CODES,
  DB_ERROR_CODES,
  FACS_KNOWLEDGE_ERROR_CODES,
  isHairuiboErrorCode,
  HairuiboError,
} from './index';

describe('error-codes', () => {
  it('all error codes follow HAIRUIBO_<MODULE>_<SEV>_<SEQ> format', () => {
    const pattern = /^HAIRUIBO_[A-Z]+_[EWI]_\d{4}$/;
    for (const [, code] of Object.entries(ALL_ERROR_CODES)) {
      expect(code).toMatch(pattern);
    }
  });

  it('DB error codes are a subset of all error codes', () => {
    for (const code of Object.values(DB_ERROR_CODES)) {
      expect(isHairuiboErrorCode(code)).toBe(true);
    }
  });

  it('FACS knowledge codes are registered, unique and in their own module block', () => {
    const codes = Object.values(FACS_KNOWLEDGE_ERROR_CODES);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) {
      expect(isHairuiboErrorCode(code)).toBe(true);
      expect(code).toMatch(/^HAIRUIBO_FACSKNOWLEDGE_E_\d{4}$/);
    }
  });

  it('isHairuiboErrorCode returns false for invalid codes', () => {
    expect(isHairuiboErrorCode('INVALID_CODE')).toBe(false);
    expect(isHairuiboErrorCode('')).toBe(false);
  });

  it('HairuiboError carries code and context', () => {
    const error = new HairuiboError(DB_ERROR_CODES.CONNECTION_FAILED, 'Connection failed', {
      host: 'localhost',
    });
    expect(error.name).toBe('HairuiboError');
    expect(error.code).toBe('HAIRUIBO_DB_E_0001');
    expect(error.message).toBe('Connection failed');
    expect(error.context).toEqual({ host: 'localhost' });
  });

  it('HairuiboError toString includes code', () => {
    const error = new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, 'Not found');
    expect(error.toString()).toContain('HAIRUIBO_DB_E_0020');
  });

  it('HairuiboError toJSON produces serializable object', () => {
    const error = new HairuiboError(DB_ERROR_CODES.CONNECTION_FAILED, 'Failed', { port: 5432 });
    const json = error.toJSON();
    expect(json.code).toBe('HAIRUIBO_DB_E_0001');
    expect(json.context).toEqual({ port: 5432 });
  });
});
