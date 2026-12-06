const MAX_BYTES = 5 * 1024 * 1024; // 5 MB of HTML is plenty for a page scan.
const TIMEOUT_MS = 15_000;

export class ScanError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ScanError';
    this.status = status;
  }
}

/**
 * Accept "example.com" as well as a full URL, and reject anything that is not
 * plain HTTP(S).
 */
export function normalizeUrl(input) {
  const raw = String(input ?? '').trim();
  if (!raw) throw new ScanError('Please enter a URL to inspect.');

  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;

  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new ScanError('That does not look like a valid URL.');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ScanError('Only http:// and https:// URLs can be inspected.');
  }

  if (url.username || url.password) {
    throw new ScanError('URLs with embedded credentials are not supported.');
  }

  // Light guard against the most obvious cloud-metadata endpoints. Local and
  // private addresses are allowed on purpose: scanning your own dev server is
  // a core use case for a personal QA tool.
  const blockedHosts = new Set(['169.254.169.254', 'metadata.google.internal']);
  if (blockedHosts.has(url.hostname.toLowerCase())) {
    throw new ScanError('That host is not allowed.');
  }

  url.hash = '';
  return url;
}

/**
 * Fetch a page and return its HTML plus a little response metadata.
 */
export async function fetchPage(input) {
  const url = normalizeUrl(input);
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response;
  try {
    response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
        'user-agent':
          'WebInspectLite/0.1 (+https://github.com/aaroncmd-1/webinspectlite-wip)',
      },
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new ScanError(`The site took longer than ${TIMEOUT_MS / 1000}s to respond.`, 504);
    }
    throw new ScanError(
      `Could not reach the site. ${error.cause?.code ?? error.message}`,
      502,
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new ScanError(`The site responded with HTTP ${response.status}.`, 502);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType && !/html|xml/i.test(contentType)) {
    throw new ScanError(`Expected an HTML page but received "${contentType}".`, 415);
  }

  const declaredLength = Number(response.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_BYTES) {
    throw new ScanError('The page is too large to inspect (over 5 MB).', 413);
  }

  const html = await response.text();
  if (Buffer.byteLength(html, 'utf8') > MAX_BYTES) {
    throw new ScanError('The page is too large to inspect (over 5 MB).', 413);
  }

  return {
    html,
    finalUrl: response.url || url.toString(),
    status: response.status,
    contentType,
    durationMs: Date.now() - startedAt,
  };
}
