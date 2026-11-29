import { safeStorage, app } from 'electron';
import { readFileSync, lstatSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { assertPromptSourceId } from '@hairuibo/prompt-domain';
import type { CredentialReference } from '@hairuibo/database';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';

/** Reads an OS-encrypted handle; secrets never enter Project DB, IPC or logs. */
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
    const info = lstatSync(file);
    if (
      info.isSymbolicLink() ||
      !info.isFile() ||
      info.size > 16_384 ||
      !realpathSync(file).startsWith(realpathSync(root) + sep)
    )
      return unavailable();
    const secret = safeStorage.decryptString(readFileSync(file));
    if (!secret.trim() || /[\r\n]/.test(secret)) return unavailable();
    return secret;
  } catch {
    return unavailable();
  }
}
