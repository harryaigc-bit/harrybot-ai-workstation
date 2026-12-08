import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import { compareSemver, parseSemver } from './bundle.utils';
import {
  MIN_CONTENT_VERSION,
  SUPPORTED_CONTENT_MAJOR,
  SUPPORTED_FORMAT_VERSIONS,
  SUPPORTED_SCHEMA_VERSIONS,
} from './facs-knowledge.constants';
export interface BundleVersions {
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly contentVersion: string;
}
export function assertSupportedVersions(versions: BundleVersions): void {
  if (!SUPPORTED_FORMAT_VERSIONS.includes(versions.formatVersion)) {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_FORMAT_UNSUPPORTED,
      'Unsupported bundle format version',
      {
        formatVersion: versions.formatVersion,
        supported: SUPPORTED_FORMAT_VERSIONS,
      },
    );
  }
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(versions.schemaVersion)) {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_SCHEMA_UNSUPPORTED,
      'Unsupported knowledge schema version',
      {
        schemaVersion: versions.schemaVersion,
        supported: SUPPORTED_SCHEMA_VERSIONS,
      },
    );
  }
  const content = parseSemver(versions.contentVersion);
  const minimum = parseSemver(MIN_CONTENT_VERSION);
  const compatible =
    content !== null &&
    minimum !== null &&
    content[0] === SUPPORTED_CONTENT_MAJOR &&
    compareSemver(content, minimum) >= 0;
  if (!compatible) {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_CONTENT_INCOMPATIBLE,
      'Incompatible content version',
      {
        contentVersion: versions.contentVersion,
        supportedMajor: SUPPORTED_CONTENT_MAJOR,
        minimum: MIN_CONTENT_VERSION,
      },
    );
  }
}
