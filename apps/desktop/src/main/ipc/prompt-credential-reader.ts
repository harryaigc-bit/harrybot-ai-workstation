import { safeStorage, app } from 'electron';
import { readCredentialFile } from '../settings/read-credential-file';
import { join, resolve } from 'node:path';
import { assertPromptSourceId } from '@hairuibo/prompt-domain';
import type { CredentialReference } from '@hairuibo/database';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
export async function readPromptCredential(
  reference: CredentialReference | null,
): Promise<string | null> {
  if (!reference) return null;
  const unavailable = (): never => {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CREDENTIAL_UNAVAILABLE,
      'The configured secure credential is unavailable.',
    );
  };
  if (
    (reference.status !== 'VERIFIED' && reference.status !== 'PENDING') ||
    reference.deletedAt !== null ||
    reference.credentialType !== 'API_KEY' ||
    !safeStorage.isEncryptionAvailable() ||
    !reference.credentialRef.startsWith('hairuibo-safe-storage:')
  )
    return unavailable();
  const id = reference.credentialRef.slice('hairuibo-safe-storage:'.length);
  assertPromptSourceId(id, 'secure handle');
  try {
    const root = resolve(app.getPath('userData'), 'credentials');
    const file = join(root, `${id}.bin`);
    const secret = safeStorage.decryptString(readCredentialFile(file, root));
    if (!secret.trim() || /[\r\n]/.test(secret)) return unavailable();
    return secret;
  } catch {
    return unavailable();
  }
}
