import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, open, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { FileExistsError, writeFileSafely } from './safeFileWrite.ts';

const createdDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'envsync-cli-test-'));
  createdDirs.push(dir);
  return dir;
}

describe('writeFileSafely', () => {
  afterEach(async () => {
    while (createdDirs.length > 0) {
      const dir = createdDirs.pop();
      if (dir) {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });

  it('creates a new file in fail mode without leaving temp files behind', async () => {
    const dir = await makeTempDir();
    const target = join(dir, '.env');

    const result = await writeFileSafely(target, 'PORT=8080\n', { mode: 'fail' });

    assert.equal(result.targetPath, target);
    assert.equal(result.backupPath, null);
    assert.equal(result.bytesWritten, Buffer.byteLength('PORT=8080\n', 'utf8'));
    assert.equal(await readFile(target, 'utf8'), 'PORT=8080\n');
    assert.deepEqual(await readdir(dir), ['.env']);
  });

  it('throws FileExistsError when mode is fail and target already exists', async () => {
    const dir = await makeTempDir();
    const target = join(dir, '.env');
    await writeFile(target, 'EXISTING=1\n', 'utf8');

    await assert.rejects(
      () => writeFileSafely(target, 'NEW=2\n', { mode: 'fail' }),
      FileExistsError,
    );
    assert.equal(await readFile(target, 'utf8'), 'EXISTING=1\n');
  });

  it('rejects directory targets', async () => {
    const dir = await makeTempDir();
    const targetDir = join(dir, 'subdir');
    await mkdir(targetDir);

    await assert.rejects(
      () => writeFileSafely(targetDir, 'A=1\n', { mode: 'overwrite' }),
      /directory target/i,
    );
  });

  it('rejects invalid targetPath and invalid backupSuffix values', async () => {
    const dir = await makeTempDir();
    const target = join(dir, '.env');
    await writeFile(target, 'OLD=1\n', 'utf8');

    await assert.rejects(
      () => writeFileSafely('', 'A=1\n', { mode: 'fail' }),
      /non-empty/i,
    );

    for (const badSuffix of ['', '   ', '../bak', 'sub/bak', 'sub\\bak', '..bak']) {
      await assert.rejects(
        () => writeFileSafely(target, 'NEW=2\n', { mode: 'backup', backupSuffix: badSuffix }),
        /backupSuffix/i,
      );
    }
  });

  it('rejects invalid backup suffixes without creating a missing target or other files', async () => {
    const dir = await makeTempDir();
    const target = join(dir, 'config.txt');

    for (const backupSuffix of ['', '   ', '..x', 'sub/b', 'sub\\b']) {
      await assert.rejects(
        () => writeFileSafely(target, 'new', { mode: 'backup', backupSuffix }),
        /backupSuffix/i,
      );
      assert.deepEqual(await readdir(dir), []);
    }
  });

  it('creates only the missing target with a default or valid custom backup suffix', async () => {
    for (const options of [{ mode: 'backup' }, { mode: 'backup', backupSuffix: '.prev' }] as const) {
      const dir = await makeTempDir();
      const target = join(dir, 'config.txt');

      const result = await writeFileSafely(target, 'new', options);

      assert.equal(result.backupPath, null);
      assert.equal(await readFile(target, 'utf8'), 'new');
      assert.deepEqual(await readdir(dir), ['config.txt']);
    }
  });

  it('creates a backup of existing file before overwriting and refuses to clobber existing backup by default', async () => {
    const dir = await makeTempDir();
    const target = join(dir, '.env');
    await writeFile(target, 'OLD_KEY=old\n', 'utf8');

    const result = await writeFileSafely(target, 'NEW_KEY=new\n', { mode: 'backup' });

    assert.equal(result.backupPath, join(dir, '.env.bak'));
    assert.equal(await readFile(target, 'utf8'), 'NEW_KEY=new\n');
    assert.equal(await readFile(join(dir, '.env.bak'), 'utf8'), 'OLD_KEY=old\n');

    await assert.rejects(
      () => writeFileSafely(target, 'THIRD=3\n', { mode: 'backup' }),
      FileExistsError,
    );
    assert.equal(await readFile(join(dir, '.env.bak'), 'utf8'), 'OLD_KEY=old\n');

    const overwritten = await writeFileSafely(target, 'THIRD=3\n', {
      mode: 'backup',
      overwriteExistingBackup: true,
    });
    assert.equal(overwritten.backupPath, join(dir, '.env.bak'));
    assert.equal(await readFile(join(dir, '.env.bak'), 'utf8'), 'NEW_KEY=new\n');
    assert.equal(await readFile(target, 'utf8'), 'THIRD=3\n');
  });

  it('overwrites existing file without backup when mode is overwrite', async () => {
    const dir = await makeTempDir();
    const target = join(dir, '.env');
    await writeFile(target, 'OLD_KEY=old\n', 'utf8');

    const result = await writeFileSafely(target, 'NEW_KEY=new\n', { mode: 'overwrite' });

    assert.equal(result.backupPath, null);
    assert.equal(await readFile(target, 'utf8'), 'NEW_KEY=new\n');
    assert.deepEqual(await readdir(dir), ['.env']);
  });

  it('cleans up temporary file when rename/write fails', async () => {
    const dir = await makeTempDir();
    const target = join(dir, '.env');
    await writeFile(target, 'LOCKED=1\n', 'utf8');

    // On Windows, setting read-only attribute (0o444) or holding an open handle can block overwrite;
    // on POSIX, making the parent directory read-only blocks rename/create cleanly.
    let cleanupMode: 'dir' | 'file' = 'dir';
    if (process.platform === 'win32') {
      cleanupMode = 'file';
      await chmod(target, 0o444);
      const handle = await open(target, 'r');
      try {
        await assert.rejects(
          () => writeFileSafely(target, 'NEW=2\n', { mode: 'overwrite' }),
        );
      } finally {
        await handle.close();
        await chmod(target, 0o600);
      }
    } else {
      await chmod(dir, 0o555);
      try {
        await assert.rejects(
          () => writeFileSafely(target, 'NEW=2\n', { mode: 'overwrite' }),
        );
      } finally {
        await chmod(dir, 0o755);
      }
    }

    const entries = await readdir(dir);
    assert.deepEqual(
      entries.filter((name) => name.endsWith('.tmp')),
      [],
      `Expected no leftover .tmp files (${cleanupMode} failure path)`,
    );
  });

  it('rejects symlinked target and symlinked backup when OS permits symlink creation', async (t) => {
    const dir = await makeTempDir();
    const realFile = join(dir, 'real.env');
    const linkTarget = join(dir, 'link.env');
    await writeFile(realFile, 'REAL=1\n', 'utf8');

    try {
      await symlink(realFile, linkTarget);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') {
        t.skip('OS does not permit unprivileged symlink creation on this host');
        return;
      }
      throw error;
    }

    await assert.rejects(
      () => writeFileSafely(linkTarget, 'NEW=2\n', { mode: 'overwrite' }),
      /symbolic link target/i,
    );

    const target = join(dir, '.env');
    await writeFile(target, 'DATA=1\n', 'utf8');
    await symlink(realFile, join(dir, '.env.bak'));

    await assert.rejects(
      () => writeFileSafely(target, 'DATA=2\n', { mode: 'backup', overwriteExistingBackup: true }),
      /symbolic link backup/i,
    );
  });
});
