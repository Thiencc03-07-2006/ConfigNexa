import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, copyFile, lstat, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

export type OverwriteMode = 'fail' | 'overwrite' | 'backup';

export interface SafeWriteOptions {
  mode: OverwriteMode;
  backupSuffix?: string;
  /**
   * When false (default), an existing backup file is never silently overwritten.
   */
  overwriteExistingBackup?: boolean;
}

export interface SafeWriteResult {
  targetPath: string;
  backupPath: string | null;
  bytesWritten: number;
}

/**
 * Raised when writing in 'fail' mode and the destination file already exists,
 * or when a backup file already exists and overwriteExistingBackup is false.
 */
export class FileExistsError extends Error {
  constructor(targetPath: string) {
    super(`Destination file already exists: ${targetPath}`);
    this.name = 'FileExistsError';
  }
}

function isErrorWithCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}

function validateTargetPath(targetPath: string): void {
  if (typeof targetPath !== 'string' || targetPath.trim().length === 0) {
    throw new Error('targetPath must be a non-empty string');
  }
  if (targetPath.includes('\0')) {
    throw new Error('targetPath must not contain null bytes');
  }
  const base = basename(targetPath);
  if (base.length === 0 || base === '.' || base === '..') {
    throw new Error(`Invalid targetPath filename: ${targetPath}`);
  }
}

function validateBackupSuffix(targetPath: string, suffix: string): string {
  if (typeof suffix !== 'string' || suffix.trim().length === 0) {
    throw new Error('backupSuffix must be a non-empty string');
  }
  if (suffix.includes('\0') || suffix.includes('/') || suffix.includes('\\')) {
    throw new Error('backupSuffix must not contain null bytes or path separators');
  }
  if (suffix.includes('..')) {
    throw new Error('backupSuffix must not contain traversal sequences');
  }
  const candidate = `${targetPath}${suffix}`;
  if (resolve(candidate) === resolve(targetPath)) {
    throw new Error('backupSuffix must resolve to a distinct path');
  }
  return candidate;
}

async function lstatOrNull(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (isErrorWithCode(error, 'ENOENT')) {
      return null;
    }
    throw error;
  }
}

/**
 * Writes content safely to targetPath with symlink/directory guards and optional backup.
 *
 * Security & platform limitations:
 * - `mode: 0o600` restricts permissions on POSIX systems, but on Windows/NTFS Node.js only
 *   toggles the legacy read-only attribute and does NOT enforce restrictive NTFS ACLs.
 * - `mode: 'fail'` uses `flag: 'wx'` (O_CREAT | O_EXCL) for atomic no-clobber creation of new
 *   files; however, `lstat` checks and `overwrite`/`backup` sequences are not atomic against
 *   hostile concurrent filesystem modifications in the same directory.
 */
export async function writeFileSafely(
  targetPath: string,
  content: string,
  options: SafeWriteOptions,
): Promise<SafeWriteResult> {
  validateTargetPath(targetPath);

  const existingStat = await lstatOrNull(targetPath);
  if (existingStat !== null) {
    if (existingStat.isSymbolicLink()) {
      throw new Error(`Refusing to overwrite symbolic link target: ${targetPath}`);
    }
    if (existingStat.isDirectory()) {
      throw new Error(`Refusing to overwrite directory target: ${targetPath}`);
    }
    if (options.mode === 'fail') {
      throw new FileExistsError(targetPath);
    }
  }

  const bytesWritten = Buffer.byteLength(content, 'utf8');

  if (options.mode === 'fail') {
    try {
      await writeFile(targetPath, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    } catch (error) {
      if (isErrorWithCode(error, 'EEXIST')) {
        throw new FileExistsError(targetPath);
      }
      throw error;
    }
    return {
      targetPath,
      backupPath: null,
      bytesWritten,
    };
  }

  const backupCandidate = options.mode === 'backup'
    ? validateBackupSuffix(targetPath, options.backupSuffix ?? '.bak')
    : null;
  const backupPath = existingStat !== null ? backupCandidate : null;
  if (backupPath !== null) {
    const existingBackupStat = await lstatOrNull(backupPath);
    if (existingBackupStat !== null) {
      if (existingBackupStat.isSymbolicLink()) {
        throw new Error(`Refusing to overwrite symbolic link backup: ${backupPath}`);
      }
      if (existingBackupStat.isDirectory()) {
        throw new Error(`Refusing to overwrite directory backup: ${backupPath}`);
      }
      if (!options.overwriteExistingBackup) {
        throw new FileExistsError(backupPath);
      }
    }

    const copyFlags = options.overwriteExistingBackup ? 0 : constants.COPYFILE_EXCL;
    await copyFile(targetPath, backupPath, copyFlags);
    await chmod(backupPath, 0o600).catch(() => undefined);
  }

  const tempPath = join(
    dirname(targetPath),
    `.${basename(targetPath)}.${process.pid}.${randomUUID()}.tmp`,
  );

  try {
    await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await rename(tempPath, targetPath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }

  return {
    targetPath,
    backupPath,
    bytesWritten,
  };
}
