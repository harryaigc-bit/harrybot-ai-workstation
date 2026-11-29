import { describe, expect, it } from 'vitest';
import {
  LIBRARY_DEFINITIONS,
  libraryOfEntryType as backendLibraryOf,
} from '@hairuibo/database-entry-core';
import { LIBRARIES, libraryOfEntryType } from './library-meta';

describe('library meta mirrors the Library Catalog registry', () => {
  it('has the same ten libraries in the same order, with the same work groups and fields', () => {
    expect(LIBRARIES.map((item) => item.key)).toEqual(LIBRARY_DEFINITIONS.map((item) => item.key));
    for (const definition of LIBRARY_DEFINITIONS) {
      const meta = LIBRARIES.find((item) => item.key === definition.key);
      expect(meta?.name).toBe(definition.nameZh);
      expect(meta?.hasWorkGroups).toBe(definition.hasWorkGroups);
      expect(meta?.fields).toEqual(definition.fields);
    }
  });

  it('maps every entry type to the backend’s library', () => {
    for (const definition of LIBRARY_DEFINITIONS) {
      for (const entryType of definition.entryTypes) {
        expect(libraryOfEntryType(entryType)).toBe(backendLibraryOf(entryType)?.key);
      }
    }
  });
});
