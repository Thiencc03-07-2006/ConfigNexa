import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatSafeCliError, redactAuthHeaders, redactKnownSecrets } from './redact.ts';

// Public output contract and scan window of redact.ts (private constants).
const OUTPUT_LIMIT = 16_384;
const SCAN_LIMIT = 65_536;
const SUFFIX = '... [TRUNCATED]';
const EXPORT_LIMIT = OUTPUT_LIMIT - SUFFIX.length;

describe('redactKnownSecrets', () => {
  it('preserves gaps and merges adjacent or intersecting known values', () => {
    const values = ['abc', 'abc', ''];
    assert.equal(redactKnownSecrets('L|abc|R', values), 'L|[REDACTED]|R');
    assert.equal(redactKnownSecrets('L|abc/abc|R', values), 'L|[REDACTED]/[REDACTED]|R');
    assert.equal(redactKnownSecrets('L|abcabc|R', values), 'L|[REDACTED]|R');
    assert.equal(redactKnownSecrets('L|abcde|R', ['cde', 'abc']), 'L|[REDACTED]|R');
  });

  it('covers both overlapping occurrences of one value', () => {
    assert.equal(redactKnownSecrets('L|ababa|R', ['aba']), 'L|[REDACTED]|R');
  });

  it('joins an overlap chain into one marker in CLI errors', () => {
    const error = new Error('L|abababa|R');
    assert.equal(formatSafeCliError(error, ['aba', 'aba']), 'L|[REDACTED]|R');
  });

  it('covers dense overlaps through the last unit', () => {
    const value = 'q'.repeat(257);
    const input = 'L|' + value.repeat(16) + 'q|R';
    assert.equal(redactKnownSecrets(input, [value, value]), 'L|[REDACTED]|R');
  });

  it('covers an overlap crossing E without pulling in the tail', () => {
    const pad = 'P'.repeat(EXPORT_LIMIT - 5);
    // Shrink the pad so a missed unit at E - 1 would be visible before the suffix.
    const input = pad + '|ababa' + 'v'.repeat(100);
    assert.equal(redactKnownSecrets(input, [pad, 'aba']), '[REDACTED]|[REDACTED]' + SUFFIX);
  });

  it('drops a split pair at E - 1 after merging overlaps', () => {
    const pad = 'P'.repeat(EXPORT_LIMIT - 8);
    const input = pad + '|ababa|🔑' + 'v'.repeat(100);
    const output = redactKnownSecrets(input, [pad, 'aba']);
    assert.ok(output.isWellFormed());
    assert.equal(output, '[REDACTED]|[REDACTED]|' + SUFFIX);
  });

  for (const extra of [0, 1]) {
    it(`joins overlaps to a known value ending at S + ${extra}`, () => {
      // The second "aba" bridges the first occurrence and the long value at index 6.
      const longValue = 'a' + 'Q'.repeat(SCAN_LIMIT - 7 + extra);
      const input = 'L|abab' + longValue;
      assert.equal(input.length, SCAN_LIMIT + extra);
      assert.equal(redactKnownSecrets(input, ['aba', longValue]), 'L|[REDACTED]' + SUFFIX);
    });
  }

  it('replaces known secret values longest-first without leaking substrings', () => {
    const input = 'failed pushing value="abc-123-xyz" and backup="abc-123"';
    const result = redactKnownSecrets(input, ['abc-123', 'abc-123-xyz', '']);

    assert.equal(result, 'failed pushing value="[REDACTED]" and backup="[REDACTED]"');
    assert.doesNotMatch(result, /abc-123/);
  });

  it('handles regex special characters in secret values literally', () => {
    const secret = 'p@ss.w0rd+$[1]*(2)?';
    const result = redactKnownSecrets(`error for ${secret} failed`, [secret]);

    assert.equal(result, 'error for [REDACTED] failed');
  });

  it('redacts a boundary-straddling known secret before truncating to 16,384 chars', () => {
    const prefix = 'x'.repeat(16_350);
    const longSecret = `SECRET_PREFIX_${'Z'.repeat(3_000)}_SECRET_SUFFIX`;
    const input = `${prefix} value=${longSecret} tail=${'y'.repeat(40_000)}`;

    const result = redactKnownSecrets(input, [longSecret]);

    assert.ok(result.length <= 16_384);
    assert.ok(result.endsWith('... [TRUNCATED]'));
    assert.doesNotMatch(result, /SECRET_PREFIX_|SECRET_SUFFIX|ZZZZZZ/);
    assert.match(result, /value=\[REDACTED\]/);
  });

  it('bounds >50 KB inputs deterministically without exceeding 16,384 chars', () => {
    const oversized = 'a'.repeat(55_000);
    const result = redactKnownSecrets(oversized, []);

    assert.equal(result.length, 16_384);
    assert.ok(result.endsWith('... [TRUNCATED]'));
  });

  it('R4.5 Cases A-F: fails closed when knownSecret starts in export region and extends past scan boundary', () => {
    // Case A: knownSecret starts at 0 and extends past MAX_SCAN_CHARS (65,536)
    const hugeSecretA = `HUGE_A_${'A'.repeat(70_000)}_END`;
    const resA = redactKnownSecrets(hugeSecretA, [hugeSecretA]);
    assert.ok(resA.length <= 16_384);
    assert.doesNotMatch(resA, /HUGE_A_|AAAAAA/);
    assert.equal(resA, '[REDACTED]... [TRUNCATED]');

    // Case B: knownSecret starts inside the export region and extends past the scan window.
    const hugeSecretB = `BOUNDARY_B_${'B'.repeat(50_000)}_END`;
    const inputB = `${'p'.repeat(16_350)}${hugeSecretB}`;
    const resB = redactKnownSecrets(inputB, [hugeSecretB]);
    assert.ok(resB.length <= 16_384);
    assert.doesNotMatch(resB, /BOUNDARY_B_|BBBBBB/);
    assert.equal(resB, `${'p'.repeat(16_350)}[REDACTED]... [TRUNCATED]`);

    // Case C: knownSecret starts near MAX_SCAN_CHARS (outside exportLimit) and extends past 65,536
    const hugeSecretC = `SCAN_EDGE_C_${'C'.repeat(5_000)}_END`;
    const inputC = `${'p'.repeat(63_000)}${hugeSecretC}`;
    const resC = redactKnownSecrets(inputC, [hugeSecretC]);
    assert.ok(resC.length <= 16_384);
    assert.doesNotMatch(resC, /SCAN_EDGE_C_|CCCCCC/);

    // Case D: consecutive knownSecrets where first is huge and second is near scan boundary
    const firstD = `FIRST_D_${'D'.repeat(55_000)}_END`;
    const secondD = `SECOND_D_${'E'.repeat(15_000)}_END`;
    const resD = redactKnownSecrets(`${firstD} ${secondD}`, [firstD, secondD]);
    assert.ok(resD.length <= 16_384);
    assert.doesNotMatch(resD, /FIRST_D_|SECOND_D_|DDDDDD|EEEEEE/);
    assert.equal(resD, '[REDACTED]... [TRUNCATED]');

    // Case E: knownSecret starts after the export limit, with no pull-in.
    const afterExport = `AFTER_${'F'.repeat(100)}_END`;
    const resE = redactKnownSecrets(`${'p'.repeat(16_370)}${afterExport}`, [afterExport]);
    assert.equal(resE.length, 16_384);
    assert.doesNotMatch(resE, /AFTER_|FFFFFF/);

    // Case F: long benign input without knownSecret -> not over-redacted
    const benign = 'z'.repeat(70_000);
    const resF = redactKnownSecrets(benign, [hugeSecretA]);
    assert.equal(resF.length, 16_384);
    assert.doesNotMatch(resF, /\[REDACTED\]/);
    assert.ok(resF.startsWith('z'.repeat(100)));

    // Exact scan-remaining boundary (idx = 16_350 < exportLimit, remaining = 49_186)
    // Length == 49_186 fits inside 65_536; length == 49_187 extends 1 char past 65_536
    const edgePad = 'x'.repeat(16_350);
    const exactFitSecret = `EXACT_FIT_🔑/"'\\_${'E'.repeat(49_169)}`;
    assert.equal(exactFitSecret.length, 49_186);
    const exactFitRes = redactKnownSecrets(`${edgePad}${exactFitSecret}`, [exactFitSecret]);
    assert.equal(exactFitRes, `${edgePad}[REDACTED]... [TRUNCATED]`);

    const overByOneSecret = `${exactFitSecret}X`;
    assert.equal(overByOneSecret.length, 49_187);
    const overByOneRes = redactKnownSecrets(`${edgePad}${overByOneSecret}`, [overByOneSecret]);
    assert.equal(overByOneRes, `${edgePad}[REDACTED]... [TRUNCATED]`);
    assert.doesNotMatch(overByOneRes, /EXACT_FIT_|EEEEEE/);
  });

  it('clips known-secret markers at the export limit for exact scan fits and one-unit overruns', () => {
    for (const [start, fragment] of [
      [EXPORT_LIMIT - 2, '[R'],
      [EXPORT_LIMIT - 1, '['],
      [EXPORT_LIMIT, ''],
      [EXPORT_LIMIT + 1, ''],
      [SCAN_LIMIT - 1, ''],
    ] as const) {
      const remaining = SCAN_LIMIT - start;
      for (const extra of [0, 1]) {
        const secret = 'Z'.repeat(remaining + extra);
        const input = 'x'.repeat(start) + secret;
        assert.equal(input.indexOf(secret), start);
        assert.equal(secret.length, remaining + extra);
        assert.equal(input.length, SCAN_LIMIT + extra);

        const output = redactKnownSecrets(input, [secret]);
        assert.equal(output.length, OUTPUT_LIMIT);
        assert.ok(output.endsWith(SUFFIX));
        assert.equal(
          output,
          'x'.repeat(Math.min(start, EXPORT_LIMIT)) + fragment + SUFFIX,
          `start=${start}, extra=${extra}`,
        );
      }
    }
  });
});

describe('AUD-46E-01 malformed JSON', () => {
  const breaks = { LF: '\n', CR: '\r', CRLF: '\r\n', LS: '\u2028', PS: '\u2029', NEL: '\u0085' };
  for (const [name, line] of Object.entries(breaks)) {
    it('EOF ' + name, () => {
      assert.equal(redactAuthHeaders('{"password":"SYN\\' + line), '{"password":"[REDACTED]');
    });

    it('continued ' + name, () => {
      const prefix = '{"env":"dev","Api_Key" : "';
      assert.equal(redactAuthHeaders(prefix + '🔑\\' + line + 'tail'), prefix + '[REDACTED]');
    });

    it('closed ' + name, () => {
      const prefix = '{"Authorization":"';
      const suffix = '","ok":true}';
      assert.equal(redactAuthHeaders(prefix + 'SYN\\' + line + 'x\\"y' + suffix), prefix + '[REDACTED]' + suffix);
    });
  }

  it('CRLF split at scan limit', () => {
    const prefix = '{"token":"';
    const input = prefix + 'x'.repeat(SCAN_LIMIT - prefix.length - 2) + '\\\r\ntail';
    assert.equal(input[SCAN_LIMIT - 1], '\r');
    const output = redactAuthHeaders(input);
    assert.equal(output.length, prefix.length + 10 + SUFFIX.length);
    assert.equal(output, prefix + '[REDACTED]' + SUFFIX);
  });

  it('escape controls', () => {
    for (const tail of ['\\', '\\n', '\nmore', '\\\\']) {
      assert.equal(redactAuthHeaders('{"password":"SYN' + tail), '{"password":"[REDACTED]');
    }
    const note = '{"note":"SYN\\\nmore';
    assert.equal(redactAuthHeaders(note), note);
  });
});

function assertJson(actual: string, expected: string) {
  assert.equal(actual, expected);
  assert.deepEqual(JSON.parse(actual), JSON.parse(expected));
}

describe('AUD-46E-02 valid JSON', () => {
  const cases = [
    [
      'Cookie',
      '{"note":"Cookie: sid=demo","status":200}',
      '{"note":"Cookie: [REDACTED]","status":200}',
    ],
    [
      'Set-Cookie',
      '{"message":"Set-Cookie: sid=X; Secure","token":"v","env":"DEV"}',
      '{"message":"Set-Cookie: [REDACTED]","token":"[REDACTED]","env":"DEV"}',
    ],
    [
      'host port',
      '{"note":"https://example.test:8080","status":200}',
      '{"note":"https://example.test:8080","status":200}',
    ],
    [
      'at in sibling',
      '{"url":"https://example.test:8080","mail":"id@host"}',
      '{"url":"https://example.test:8080","mail":"id@host"}',
    ],
    [
      'port and query',
      '{"url":"https://example.test:8080?token=X&env=dev","n":3}',
      '{"url":"https://example.test:8080?token=[REDACTED]&env=dev","n":3}',
    ],
    [
      'sensitive header',
      '{"password":"Cookie: demo","extra":"kept"}',
      '{"password":"[REDACTED]","extra":"kept"}',
    ],
    [
      'sensitive URL',
      '{"password":"https://example.test:8080","extra":"kept"}',
      '{"password":"[REDACTED]","extra":"kept"}',
    ],
    [
      'nested escapes',
      '{"n":["a\\\\\\"b Cookie: sid=\\"x\\"\\\\","Set-Cookie: v","https://u:p@h/x?code=z"],"ok":true}',
      '{"n":["a\\\\\\"b Cookie: [REDACTED]","Set-Cookie: [REDACTED]","https://[REDACTED]@h/x?code=[REDACTED]"],"ok":true}',
    ],
    [
      'escaped delimiter',
      '{"msg":"Authorization: Bearer SYN\\" end","ok":1}',
      '{"msg":"Authorization: [REDACTED]\\" end","ok":1}',
    ],
    [
      'URL credentials',
      '{"n":"https://u:p@h/x?code=z&env=dev","ok":true}',
      '{"n":"https://[REDACTED]@h/x?code=[REDACTED]&env=dev","ok":true}',
    ],
    [
      'escaped port boundaries',
      '{"quote":"see \\"https://sample.test:443\\"","lines":["https://h:80\\nnext","https://[::1]:9000\\tend"],"ok":true}',
      '{"quote":"see \\"https://sample.test:443\\"","lines":["https://h:80\\nnext","https://[::1]:9000\\tend"],"ok":true}',
    ],
    [
      'numeric credentials',
      '["https://u:123@h","https://site.test:443#ref","https://[::1]:8080"]',
      '["https://[REDACTED]@h","https://site.test:443#ref","https://[::1]:8080"]',
    ],
    [
      'root string',
      '"Cookie: sid=X"',
      '"Cookie: [REDACTED]"',
    ],
  ] as const;
  for (const [name, input, expected] of cases) {
    it(name, () => assertJson(redactAuthHeaders(input), expected));
  }
});

describe('JSON and text controls', () => {
  it('plain JSON', () => {
    const input = '{"env":"dev","count":42,"n":["a\\\\b","cookie"]}';
    assertJson(redactAuthHeaders(input), input);
  });

  it('sensitive JSON', () => {
    const input = '{"Authorization":"Bearer X","ok":1}';
    assertJson(redactAuthHeaders(input), '{"Authorization":"[REDACTED]","ok":1}');
  });

  it('known overlap', () => {
    const input = '{"msg":"ababa","status":200}';
    assertJson(formatSafeCliError(input, ['aba']), '{"msg":"[REDACTED]","status":200}');
  });

  it('quoted cookies', () => {
    const input = 'Cookie: a="one"; b=two\r\nSet-Cookie: id=X; HttpOnly\nok';
    assert.equal(redactAuthHeaders(input), 'Cookie: [REDACTED]\r\nSet-Cookie: [REDACTED]\nok');
  });

  it('JSON-like cookies', () => {
    const input = 'Cookie: ids=["one","two"]; sid=end\r\nSet-Cookie: sid={"id":"v"}; Secure\nCookie: a, "b"; theme=dark\nok';
    assert.equal(redactAuthHeaders(input), 'Cookie: [REDACTED]\r\nSet-Cookie: [REDACTED]\nCookie: [REDACTED]\nok');
  });

  it('mixed JSON and headers', () => {
    const input = 'Cookie: a\nlog {"note":"Cookie: sid=X","status":200}\nSet-Cookie: sid=Y';
    assert.equal(redactAuthHeaders(input), 'Cookie: [REDACTED]\nlog {"note":"Cookie: [REDACTED]","status":200}\nSet-Cookie: [REDACTED]');
  });

  it('plain URLs', () => {
    const input = 'https://example.test:8080 https://example.test/x';
    assert.equal(redactAuthHeaders(input), input);
  });

  it('ordinary credentials', () => {
    const input = 'https://u:p@host/x https://user@h';
    assert.equal(redactAuthHeaders(input), 'https://[REDACTED]@host/x https://[REDACTED]@h');
  });

  it('malformed URLs', () => {
    const input = 'https://u:p@\nhttps://u:p';
    assert.equal(redactAuthHeaders(input), 'https://[REDACTED]@\nhttps://[REDACTED]');
  });
});

describe('redactAuthHeaders', () => {
  it('preserves JSON delimiters after escaped quotes and paired backslashes', () => {
    const input = '{"password":"a\\"b\\n\\\\","note":"ok"}';
    assert.equal(redactAuthHeaders(input), '{"password":"[REDACTED]","note":"ok"}');
    assert.equal(redactAuthHeaders('{"password":"a\\\\'), '{"password":"[REDACTED]');
  });

  it('leaves a dangling escape in an unrelated field untouched', () => {
    const input = '{"token":"abc","note":"keep\\';
    assert.equal(redactAuthHeaders(input), '{"token":"[REDACTED]","note":"keep\\');
  });

  it('redacts a lone backslash in an unterminated JSON value', () => {
    assert.equal(redactAuthHeaders('{"password":"\\'), '{"password":"[REDACTED]');
  });

  it('redacts a dangling escape after Unicode and complete escapes', () => {
    const prefix = '🔑 {"env":"dev","Api_Key" : "';
    const input = prefix + '界🔑\\"x\\\\\\';
    assert.equal(redactAuthHeaders(input), prefix + '[REDACTED]');
  });

  it('redacts a dangling escape after repeated escape pairs', () => {
    const prefix = '{"token":"';
    const input = prefix + '\\\\'.repeat(2048) + '\\';
    const output = redactAuthHeaders(input);
    assert.equal(output.slice(-1), ']');
    assert.equal(output, prefix + '[REDACTED]');
  });

  it('redacts an escape split by the scan limit even in valid JSON', () => {
    const prefix = '{"password":"';
    const input = prefix + 'x'.repeat(SCAN_LIMIT - prefix.length - 1) + '\\n"}';
    assert.equal(input[SCAN_LIMIT - 1], '\\');
    const output = redactAuthHeaders(input);
    assert.ok(output.length <= OUTPUT_LIMIT);
    assert.equal(output.slice(prefix.length, prefix.length + 10), '[REDACTED]');
    assert.equal(output, prefix + '[REDACTED]' + SUFFIX);
  });

  it('clips the fallback marker when the value starts at E - 1', () => {
    const field = '{"password":"';
    const prefix = 'p'.repeat(EXPORT_LIMIT - 1 - field.length) + field;
    const output = redactAuthHeaders(prefix + 'x'.repeat(32) + '\\');
    assert.equal(output.length, OUTPUT_LIMIT);
    assert.equal(output.slice(EXPORT_LIMIT - 1), '[' + SUFFIX);
    assert.equal(output, prefix + '[' + SUFFIX);
  });

  it('redacts overlapping known values separately from the unfinished JSON field', () => {
    const error = new Error('ababa | {"token":"xyz\\');
    assert.equal(formatSafeCliError(error, ['aba']), '[REDACTED] | {"token":"[REDACTED]');
  });

  it('masks plain-text Authorization, Proxy-Authorization, Cookie, Set-Cookie, and X-API-Key headers', () => {
    const input = [
      'POST /api/v1/secrets HTTP/1.1',
      'Authorization: Bearer opaque.token.value',
      'Proxy-Authorization: Basic dXNlcjpwYXNz',
      'Cookie: __Host-cnx_sid=sid123; theme=dark',
      'Set-Cookie: __Host-cnx_sid=sid456; HttpOnly; Secure',
      'X-API-Key: key-secret-999',
    ].join('\n');

    const result = redactAuthHeaders(input);

    assert.match(result, /Authorization: \[REDACTED\]/);
    assert.match(result, /Proxy-Authorization: \[REDACTED\]/);
    assert.match(result, /Cookie: \[REDACTED\]/);
    assert.match(result, /Set-Cookie: \[REDACTED\]/);
    assert.match(result, /X-API-Key: \[REDACTED\]/);
    assert.doesNotMatch(result, /opaque\.token\.value|dXNlcjpwYXNz|sid123|sid456|key-secret-999/);
    assert.match(result, /POST \/api\/v1\/secrets HTTP\/1\.1/);
  });

  it('masks JSON-serialized sensitive headers without eating JSON delimiters', () => {
    const input =
      '{"headers":{"Authorization":"Bearer tok_123","X-API-Key":"k_456","Cookie":"sid=789"},"status":401}';
    const result = redactAuthHeaders(input);

    assert.equal(
      result,
      '{"headers":{"Authorization":"[REDACTED]","X-API-Key":"[REDACTED]","Cookie":"[REDACTED]"},"status":401}',
    );
    assert.doesNotThrow(() => JSON.parse(result));
  });

  it('masks URL embedded credentials and sensitive query parameters while preserving host and path', () => {
    const input =
      'GET https://alice:s3cr3t@api.example.com/callback?token=t1&access_token=t2&refresh_token=t3&secret=s1&password=p1&code=c1&api_key=k1&env=dev';
    const result = redactAuthHeaders(input);

    assert.equal(
      result,
      'GET https://[REDACTED]@api.example.com/callback?token=[REDACTED]&access_token=[REDACTED]&refresh_token=[REDACTED]&secret=[REDACTED]&password=[REDACTED]&code=[REDACTED]&api_key=[REDACTED]&env=dev',
    );
  });

  it('redacts sensitive query parameter, Authorization, JSON field, and URL credentials straddling the 16,384 boundary', () => {
    const pad = 'a'.repeat(16_330);

    const queryRes = redactAuthHeaders(`${pad}?token=BOUNDARY_TOK_${'Q'.repeat(300)}&env=dev ${'b'.repeat(40_000)}`);
    assert.ok(queryRes.length <= 16_384);
    assert.doesNotMatch(queryRes, /BOUNDARY_TOK_|QQQQQQ/);
    assert.match(queryRes, /\?token=\[REDACTED\]/);

    const authRes = redactAuthHeaders(`${pad} Authorization: Bearer BOUNDARY_AUTH_${'A'.repeat(300)} ${'b'.repeat(40_000)}`);
    assert.ok(authRes.length <= 16_384);
    assert.doesNotMatch(authRes, /BOUNDARY_AUTH_|AAAAAA/);
    assert.match(authRes, /Authorization: \[REDACTED\]/);

    const jsonRes = redactAuthHeaders(`${pad}{"Authorization":"Bearer BOUNDARY_JSON_${'J'.repeat(300)}"} ${'b'.repeat(40_000)}`);
    assert.ok(jsonRes.length <= 16_384);
    assert.doesNotMatch(jsonRes, /BOUNDARY_JSON_|JJJJJJ/);
    assert.match(jsonRes, /"Authorization":"\[REDACTED\]/);

    const urlRes = redactAuthHeaders(`${pad} https://user_b:BOUNDARY_PASS_${'P'.repeat(300)}@example.com/x ${'b'.repeat(40_000)}`);
    assert.ok(urlRes.length <= 16_384);
    assert.doesNotMatch(urlRes, /user_b|BOUNDARY_PASS_|PPPPPP/);
    assert.match(urlRes, /https:\/\/\[REDACTED\]/);
  });

  it('preserves non-sensitive diagnostic text without false positives', () => {
    const input = 'Sync failed with HTTP 503 on environment=DEV (requestId=req-42)';
    assert.equal(redactAuthHeaders(input), input);
  });

  it('redacts short malformed JSON and URL inputs below scan limit without blanket over-redaction', () => {
    assert.equal(
      redactAuthHeaders('{"Authorization":"Bearer secret123'),
      '{"Authorization":"[REDACTED]',
    );
    assert.equal(
      redactAuthHeaders('{"password":"sensitive-value'),
      '{"password":"[REDACTED]',
    );
    assert.equal(
      redactAuthHeaders('{"api_key"  :   "k_live_abc'),
      '{"api_key"  :   "[REDACTED]',
    );
    assert.equal(
      redactAuthHeaders('{"env":"DEV","message":"non-secret'),
      '{"env":"DEV","message":"non-secret',
    );
    assert.equal(
      redactAuthHeaders('{"env":"DEV","count":42}'),
      '{"env":"DEV","count":42}',
    );
    assert.equal(
      redactAuthHeaders('{"Authorization":"Bearer tok_1","env":"DEV"}'),
      '{"Authorization":"[REDACTED]","env":"DEV"}',
    );

    assert.equal(redactAuthHeaders('https://user:secret123@'), 'https://[REDACTED]@');
    assert.equal(redactAuthHeaders('https://user:secret123'), 'https://[REDACTED]');
    assert.equal(redactAuthHeaders('https://token@host/path'), 'https://[REDACTED]@host/path');
    assert.equal(redactAuthHeaders('https://127.0.0.1:8080'), 'https://127.0.0.1:8080');
    assert.equal(redactAuthHeaders('https://example.com/health'), 'https://example.com/health');
    assert.equal(redactAuthHeaders('https://example.com/unclosed?env=dev'), 'https://example.com/unclosed?env=dev');
  });

  it('never pulls content past exportLimit into output when an early large secret shrinks', () => {
    const firstHeader = `Authorization: Bearer ${'A'.repeat(50_000)}\n`;
    const beyondExportMarker = 'OUTSIDE_EXPORT_MARKER ';
    const secondUrl = `https://tok_pull_${'Z'.repeat(20_000)}@host.example/cb`;
    const input = `${firstHeader}${beyondExportMarker}${secondUrl}`;

    const result = redactAuthHeaders(input);

    assert.ok(result.length <= 16_384);
    assert.ok(result.endsWith('... [TRUNCATED]'));
    assert.doesNotMatch(result, /AAAAAA|OUTSIDE_EXPORT_MARKER|tok_pull_|ZZZZZZ/);
    assert.equal(result, 'Authorization: [REDACTED]... [TRUNCATED]');
  });

  it('handles consecutive secrets and exact limit lengths', () => {
    const multi = [
      'Authorization: Bearer tok_a',
      'Cookie: sid=b',
      'https://u:p@h.test/cb?token=c&env=dev',
      '{"password":"d"}',
    ].join('\n');
    const multiRes = redactAuthHeaders(multi);
    assert.doesNotMatch(multiRes, /tok_a|sid=b|u:p@|token=c|"d"/);
    assert.match(multiRes, /env=dev/);

    const exactOutput = 'k'.repeat(16_384);
    assert.equal(redactAuthHeaders(exactOutput), exactOutput);

    const overOutputByOne = 'k'.repeat(16_385);
    const overOutputRes = redactAuthHeaders(overOutputByOne);
    assert.equal(overOutputRes.length, 16_384);
    assert.ok(overOutputRes.endsWith('... [TRUNCATED]'));

    const exactScan = 'm'.repeat(65_536);
    assert.equal(redactAuthHeaders(exactScan).length, 16_384);

    const overScanByOne = `${'m'.repeat(65_535)}n?token=tail_tok`;
    const overScanRes = redactAuthHeaders(overScanByOne);
    assert.equal(overScanRes.length, 16_384);
    assert.doesNotMatch(overScanRes, /tail_tok/);
  });
});

describe('UTF-16 truncation', () => {
  const pair = '🔑';
  const tail = 'v'.repeat(100);

  function assertTruncated(output: string, body: string) {
    assert.ok(output.isWellFormed(), 'truncation left an unpaired surrogate');
    assert.ok(output.length <= OUTPUT_LIMIT);
    assert.equal(output, body + SUFFIX);
  }

  it('retains a complete pair at E - 2 and BMP text up to a pair at E', () => {
    const inside = 'u'.repeat(EXPORT_LIMIT - 2) + pair;
    const bmp = '界'.repeat(EXPORT_LIMIT);
    assertTruncated(redactAuthHeaders(inside + tail), inside);
    assertTruncated(redactAuthHeaders(bmp + pair + tail), bmp);
    assert.equal(redactAuthHeaders(bmp + pair), bmp + pair);
  });

  it('drops the entire pair starting at E - 1', () => {
    const pad = 'u'.repeat(EXPORT_LIMIT - 1);
    assertTruncated(redactAuthHeaders(pad + pair + tail), pad);
  });

  it('does not pull in the low surrogate beyond E after redaction shrinks the body', () => {
    const secret = 'Z'.repeat(30);
    const pad = 'u'.repeat(EXPORT_LIMIT - 1 - secret.length);
    const output = redactKnownSecrets(secret + pad + pair + tail, [secret]);
    assertTruncated(output, '[REDACTED]' + pad);
  });

  it('preserves UTF-16 at final truncation when a marker expands the body', () => {
    const pad = 'u'.repeat(EXPORT_LIMIT - 1 - '[REDACTED]'.length);
    const input = ('Z' + pad + pair).padEnd(OUTPUT_LIMIT, 'v');
    assertTruncated(redactKnownSecrets(input, ['Z']), '[REDACTED]' + pad);
  });
});

describe('formatSafeCliError', () => {
  it('redacts Error.cause and AggregateError.errors while omitting non-Error objects and raw stacks', () => {
    const rootCause = new Error('upstream Authorization: Bearer nested-tok');
    const agg = new AggregateError(
      [new Error('child fail https://u:p@host/x?secret=child-sec')],
      'outer fail with my-secret',
      { cause: rootCause },
    );

    const formatted = formatSafeCliError(agg, ['my-secret']);

    assert.doesNotMatch(formatted, /nested-tok|child-sec|my-secret|u:p@/);
    assert.match(formatted, /outer fail with \[REDACTED\]/);
    assert.match(formatted, /cause: upstream Authorization: \[REDACTED\]/);
    assert.match(formatted, /errors: \[child fail https:\/\/\[REDACTED\]@host\/x\?secret=\[REDACTED\]\]/);
  });

  it('redacts boundary-straddling known secrets inside Error messages over 50 KB', () => {
    const boundarySecret = `ERR_SECRET_${'S'.repeat(2_500)}_END`;
    const err = new Error(`${'p'.repeat(16_360)}${boundarySecret}${'q'.repeat(40_000)}`);
    const formatted = formatSafeCliError(err, [boundarySecret]);

    assert.ok(formatted.length <= 16_384);
    assert.ok(formatted.endsWith('... [TRUNCATED]'));
    assert.doesNotMatch(formatted, /ERR_SECRET_|SSSSSS/);
  });

  it('prevents shrinkage from pulling a scan-boundary knownSecret into output', () => {
    const firstSecret = `FIRST_${'F'.repeat(55_000)}_END`;
    const secondSecret = `SECOND_${'S'.repeat(20_000)}_END`;
    // secondSecret starts at ~55,012 and ends at ~75,023 (straddling 65,536 scan boundary)
    const err = new Error(`s1=${firstSecret} OUTSIDE_MARKER s2=${secondSecret}`);

    const formatted = formatSafeCliError(err, [firstSecret, secondSecret]);

    assert.ok(formatted.length <= 16_384);
    assert.doesNotMatch(formatted, /FIRST_|SECOND_|FFFFFF|SSSSSS|OUTSIDE_MARKER/);
    assert.equal(formatted, 's1=[REDACTED]... [TRUNCATED]');
  });

  it('handles cyclic Error.cause references safely without infinite recursion', () => {
    const a = new Error('err-a');
    const b = new Error('err-b', { cause: a });
    (a as Error & { cause?: unknown }).cause = b;

    const formatted = formatSafeCliError(a);
    assert.match(formatted, /\[cyclic error reference\]/);
  });

  it('does not serialize arbitrary objects wholesale', () => {
    assert.equal(formatSafeCliError('plain text fail', []), 'plain text fail');
    assert.equal(formatSafeCliError({ secret: 'raw-object-secret' }, []), 'Unexpected error');
    assert.equal(formatSafeCliError(null, []), 'Unexpected error');
  });
});
