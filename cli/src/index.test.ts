import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const cliRoot = resolve(currentDir, '..');
const packageJsonPath = resolve(cliRoot, 'package.json');
const entrypoint = resolve(cliRoot, 'dist', 'index.js');

describe('envsync CLI foundation', () => {
  it('maps bin.envsync to the built entrypoint', () => {
    const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
      version: string;
      bin?: Record<string, string>;
    };
    assert.equal(pkg.bin?.envsync, './dist/index.js');
  });

  it('prints version for --version and exits 0', () => {
    const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version: string };
    const result = spawnSync(process.execPath, [entrypoint, '--version'], { encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.equal(result.stdout.trim(), pkg.version);
  });

  it('prints foundation usage for --help and exits 0 without product subcommands', () => {
    const result = spawnSync(process.execPath, [entrypoint, '--help'], { encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /envsync/i);
    assert.match(result.stdout, /--version/);
    assert.match(result.stdout, /--help/);
    assert.doesNotMatch(result.stdout, /\blogin\b|\bpush\b|\bpull\b|\bdoctor\b|\brun\b/i);
  });

  it('rejects unknown commands with non-zero exit code and clear error message', () => {
    const result = spawnSync(process.execPath, [entrypoint, 'unknown-command'], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unknown command/i);
  });
});
