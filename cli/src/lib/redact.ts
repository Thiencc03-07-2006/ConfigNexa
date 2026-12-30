const REDACTION_MARKER = '[REDACTED]';
const TRUNCATED_SUFFIX = '... [TRUNCATED]';
const MAX_OUTPUT_CHARS = 16_384;
// 64 KB bounded scan window provides 49,152+ chars of lookahead past exportLimit while capping CPU/memory.
const MAX_SCAN_CHARS = 65_536;
const MAX_ERROR_DEPTH = 5;
const MAX_AGGREGATE_ERRORS = 10;

const SENSITIVE_JSON_KEYS =
  'proxy-authorization|authorization|x-api-key|x-auth-token|x-csrf-token|cookie|set-cookie|' +
  'password|passwd|pwd|secret|client_secret|token|access_token|refresh_token|' +
  'api_key|api-key|apikey|private_key|privatekey|passphrase|recovery_code|recoverycode|ciphertext';

// Stop at the first unescaped quote or the scan end, including a final lone backslash.
// DotAll also consumes a raw line break after a backslash in malformed input.
const JSON_CONTENT = String.raw`[^"\\]*(?:\\.[^"\\]*)*\\?`;
const JSON_SENSITIVE_FIELD = new RegExp(
  '("(?:' + SENSITIVE_JSON_KEYS + ')"\\s*:\\s*")(' + JSON_CONTENT + ')',
  'gis',
);

const COOKIE_HEADER = /\b((?:Set-Cookie|Cookie)\s*:\s*)([^\r\n]+)/gi;
// A plain Cookie header owns its entire line, even when its value looks like JSON.
// Otherwise isolate the string, leaving the closing quote for the next field's ": prefix.
const JSON_STRING_OR_COOKIE = new RegExp(
  '(?:^|[{[,]|"\\s*:)\\s*"(' + JSON_CONTENT + ')|' + COOKIE_HEADER.source,
  'gis',
);
const JSON_HOST_PORT = /^(?:[^:/\s@?#]+|\[[\da-f:.]+\]):[0-9]+(?:[?#]|\\["nrt]|$)/i;

// Group 1 is the retained prefix, group 2 the value to mask.
const HEADER_AND_URL_PATTERNS = [
  /\b((?:Proxy-)?Authorization\s*:\s*)((?:Bearer|Basic|Token|ApiKey|Digest)\s+[^\s"',}\r\n]+|[^\s"',}\r\n]+)/gi,
  COOKIE_HEADER,
  /\b((?:X-API-Key|X-Auth-Token|X-CSRF-Token)\s*:\s*)([^\s"',}\r\n]+)/gi,
  /\b([a-z][a-z0-9+.-]{1,15}:\/\/)([^/\s@]+)@/gi,
  /\b([a-z][a-z0-9+.-]{1,15}:\/\/)([^/\s@:]+:(?![0-9]+$)[^/\s@]*)$/gi,
  /([?&](?:access_token|refresh_token|token|secret|password|code|api_key)=)([^&#\s"'\],)}]+)/gi,
];

interface Span {
  start: number;
  end: number;
}

function safeUtf16Slice(text: string, maxLength: number): string {
  // The original export boundary can split a pair even when redaction shortened the body.
  let end = Math.min(text.length, maxLength);
  if (end > 0) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      end -= 1;
    }
  }
  return text.slice(0, end);
}

function collectPatternSpans(scanSlice: string, exportLimit: number): Span[] {
  const spans: Span[] = [];
  for (const match of scanSlice.matchAll(JSON_SENSITIVE_FIELD)) {
    const start = match.index + match[1].length;
    if (start < exportLimit && match[2].length > 0) {
      spans.push({ start, end: start + match[2].length });
    }
  }

  function collectText(from: number, to: number, quoted: boolean) {
    if (from >= exportLimit || to <= from) {
      return;
    }
    const text = scanSlice.slice(from, to);
    if (!/[:?&]/.test(text)) {
      return;
    }
    for (const pattern of HEADER_AND_URL_PATTERNS) {
      for (const match of text.matchAll(pattern)) {
        const start = from + match.index + match[1].length;
        let end = start + match[2].length;
        if (start >= exportLimit) {
          break;
        }
        // Include any @ in the check so user:123@host still counts as credentials.
        if (quoted && match[1].endsWith('://') && JSON_HOST_PORT.test(match[0].slice(match[1].length))) {
          continue;
        }
        if (quoted && end < to && scanSlice[end] === '"') {
          // A text rule can stop between the two characters of an escaped quote.
          let i = end;
          while (i > start && scanSlice[i - 1] === '\\') {
            i--;
          }
          end -= (end - i) % 2;
        }
        if (end > start) {
          spans.push({ start, end });
        }
      }
    }
  }

  // Match ordinary text and each JSON string separately, always in original coordinates.
  let cursor = 0;
  for (const match of scanSlice.matchAll(JSON_STRING_OR_COOKIE)) {
    if (match[1] === undefined) {
      continue;
    }
    const end = match.index + match[0].length;
    const start = end - match[1].length;
    collectText(cursor, start - 1, false);
    collectText(start, end, true);
    cursor = end + 1;
    if (cursor >= exportLimit) {
      break;
    }
  }
  collectText(cursor, scanSlice.length, false);
  return spans;
}

function collectFullMatches(scanSlice: string, exportLimit: number, secret: string, spans: Span[]) {
  const first = scanSlice.indexOf(secret);
  if (first < 0 || first >= exportLimit) {
    return;
  }
  let run = { start: first, end: first + secret.length };
  spans.push(run);
  if (run.end >= exportLimit) {
    return;
  }

  // KMP keeps the longest matching prefix after each hit without rescanning the overlap.
  const prefix = new Int32Array(secret.length);
  for (let i = 1, j = 0; i < secret.length; i++) {
    while (j > 0 && secret[i] !== secret[j]) {
      j = prefix[j - 1];
    }
    if (secret[i] === secret[j]) {
      j++;
    }
    prefix[i] = j;
  }

  let matched = prefix[secret.length - 1];
  const scanEnd = Math.min(scanSlice.length, exportLimit - 1 + secret.length);
  for (let i = run.end; i < scanEnd; i++) {
    while (matched > 0 && scanSlice[i] !== secret[matched]) {
      matched = prefix[matched - 1];
    }
    if (scanSlice[i] === secret[matched]) {
      matched++;
    }
    if (matched === secret.length) {
      const start = i + 1 - secret.length;
      if (start <= run.end) {
        run.end = i + 1;
      } else {
        run = { start, end: i + 1 };
        spans.push(run);
      }
      matched = prefix[matched - 1];
    }
  }
}

function collectKnownSecretSpans(
  scanSlice: string,
  exportLimit: number,
  scanTruncated: boolean,
  secrets: Iterable<string>,
): Span[] {
  const uniqueSecrets = Array.from(new Set(secrets))
    .filter((value) => value.length > 0)
    .sort((a, b) => b.length - a.length);

  const minBoundaryOverlap = scanSlice.length - exportLimit + 1;
  const spans: Span[] = [];

  for (const secret of uniqueSecrets) {
    collectFullMatches(scanSlice, exportLimit, secret, spans);

    if (scanTruncated && exportLimit > 0 && secret.length >= minBoundaryOverlap) {
      const anchor = secret.slice(0, minBoundaryOverlap);
      let boundaryFrom = 0;
      while (boundaryFrom < exportLimit) {
        const idx = scanSlice.indexOf(anchor, boundaryFrom);
        if (idx === -1 || idx >= exportLimit) {
          break;
        }
        const remaining = scanSlice.length - idx;
        if (secret.length > remaining && scanSlice.startsWith(secret.slice(0, remaining), idx)) {
          spans.push({ start: idx, end: exportLimit });
          break;
        }
        boundaryFrom = idx + 1;
      }
    }
  }
  return spans;
}

function renderClampedOutput(
  scanSlice: string,
  exportLimit: number,
  isTruncated: boolean,
  rawSpans: Span[],
): string {
  const relevant = rawSpans
    .filter((span) => span.start < exportLimit && span.end > span.start)
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const merged: Span[] = [];
  for (const span of relevant) {
    const last = merged[merged.length - 1];
    if (last && span.start <= last.end) {
      last.end = Math.max(last.end, span.end);
    } else {
      merged.push({ start: span.start, end: span.end });
    }
  }

  const parts: string[] = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) {
      parts.push(scanSlice.slice(cursor, span.start));
    }
    parts.push(REDACTION_MARKER);
    cursor = Math.min(span.end, exportLimit);
  }
  if (cursor < exportLimit) {
    parts.push(scanSlice.slice(cursor, exportLimit));
  }

  const rendered = parts.join('');
  if (!isTruncated && rendered.length <= MAX_OUTPUT_CHARS) {
    return rendered;
  }

  const maxBodyLength = MAX_OUTPUT_CHARS - TRUNCATED_SUFFIX.length;
  return `${safeUtf16Slice(rendered, maxBodyLength)}${TRUNCATED_SUFFIX}`;
}

function sanitizeBounded(
  input: string,
  includeHeadersAndUrls: boolean,
  secrets: Iterable<string>,
): string {
  const isTruncated = input.length > MAX_OUTPUT_CHARS;
  const maxBodyLength = MAX_OUTPUT_CHARS - TRUNCATED_SUFFIX.length;
  const exportLimit = isTruncated ? maxBodyLength : input.length;
  const scanTruncated = input.length > MAX_SCAN_CHARS;
  const scanSlice = scanTruncated ? input.slice(0, MAX_SCAN_CHARS) : input;

  const spans: Span[] = [];
  if (includeHeadersAndUrls) {
    spans.push(...collectPatternSpans(scanSlice, exportLimit));
  }
  spans.push(...collectKnownSecretSpans(scanSlice, exportLimit, scanTruncated, secrets));

  return renderClampedOutput(scanSlice, exportLimit, isTruncated, spans);
}

/**
 * Replaces known sensitive values in text longest-first within a bounded 64 KB scan window,
 * clamping export strictly to original-input coordinates <= 16,384 chars so shrinkage never
 * pulls unverified trailing data into output.
 */
export function redactKnownSecrets(input: string, secrets: Iterable<string>): string {
  return sanitizeBounded(input, false, secrets);
}

/**
 * Best-effort redaction for common HTTP auth/cookie/API-key headers, URL credentials,
 * and sensitive query parameters. Clamps output strictly to original-input coordinates <= 16,384 chars.
 */
export function redactAuthHeaders(input: string): string {
  return sanitizeBounded(input, true, []);
}

function collectErrorMessages(
  error: unknown,
  seen: WeakSet<object>,
  depth: number,
): string[] {
  if (depth > MAX_ERROR_DEPTH) {
    return ['[cause depth limit reached]'];
  }

  if (typeof error === 'string') {
    return [error];
  }

  if (!(error instanceof Error)) {
    return [];
  }

  if (seen.has(error)) {
    return ['[cyclic error reference]'];
  }
  seen.add(error);

  const parts: string[] = [error.message || error.name || 'Error'];

  if ('cause' in error && error.cause !== undefined) {
    const causeParts = collectErrorMessages(error.cause, seen, depth + 1);
    if (causeParts.length > 0) {
      parts.push(`cause: ${causeParts.join(' | ')}`);
    } else {
      parts.push('cause: [non-Error cause omitted]');
    }
  }

  if (error instanceof AggregateError && Array.isArray(error.errors)) {
    const nested = error.errors
      .slice(0, MAX_AGGREGATE_ERRORS)
      .flatMap((item) => collectErrorMessages(item, seen, depth + 1));
    if (nested.length > 0) {
      parts.push(`errors: [${nested.join('; ')}]`);
    }
  }

  return parts;
}

/**
 * Formats an unknown thrown value into a bounded, safe CLI stderr message with secrets redacted
 * using original-coordinate clamping before final 16,384-character truncation.
 */
export function formatSafeCliError(error: unknown, secrets: Iterable<string> = []): string {
  const parts = collectErrorMessages(error, new WeakSet<object>(), 0);
  const rawMessage = parts.length > 0 ? parts.join(' | ') : 'Unexpected error';
  return sanitizeBounded(rawMessage, true, secrets);
}
