import { chromium } from 'playwright';
import { normalizeUrl, ScanError } from './fetchPage.js';

const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_BYTES = 5 * 1024 * 1024;
const SETTLE_MS = 3_000;

let browserPromise = null;

function firstLine(message) {
  return String(message).split('\n')[0].trim();
}

function launchBrowser() {
  return chromium.launch({ headless: true }).then((browser) => {
    browser.on('disconnected', () => {
      browserPromise = null;
    });
    return browser;
  });
}

/**
 * Lazily start one shared Chromium instance. Reusing it keeps scans fast and
 * avoids paying the launch cost on every request.
 */
export async function getBrowser() {
  if (!browserPromise) {
    browserPromise = launchBrowser().catch((error) => {
      browserPromise = null;
      throw new ScanError(
        `Could not start the browser engine. ${firstLine(error.message)}`,
        500,
      );
    });
  }
  return browserPromise;
}

export async function closeBrowser() {
  const pending = browserPromise;
  browserPromise = null;
  if (!pending) return;

  const browser = await pending.catch(() => null);
  if (browser) await browser.close().catch(() => {});
}

/**
 * Open a page in a fresh browser context, run a callback against the live page,
 * then close the context. The shared browser itself stays warm for reuse.
 */
export async function withBrowserPage(input, run, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const url = normalizeUrl(input);
  const startedAt = Date.now();
  const browser = await getBrowser();
  let context = null;

  try {
    context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: 'en-US',
      userAgent:
        'WebInspectLite/0.2 (+https://github.com/aaroncmd-1/webinspectlite-wip)',
    });

    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);
    page.setDefaultNavigationTimeout(timeoutMs);

    let response = null;
    try {
      response = await page.goto(url.toString(), {
        waitUntil: 'domcontentloaded',
        timeout: timeoutMs,
      });
    } catch (error) {
      if (error.name === 'TimeoutError' || /timeout/i.test(error.message)) {
        throw new ScanError(
          `The page did not finish loading within ${timeoutMs / 1000}s.`,
          504,
        );
      }
      throw new ScanError(
        `The browser could not load the page. ${firstLine(error.message)}`,
        502,
      );
    }

    // Give client-side rendering a brief moment to settle without making every
    // scan wait for a fully quiet network.
    await page.waitForLoadState('networkidle', { timeout: SETTLE_MS }).catch(() => {});

    const status = response ? response.status() : null;
    if (status !== null && status >= 400) {
      throw new ScanError(`The site responded with HTTP ${status} in the browser.`, 502);
    }

    const finalUrl = page.url();
    const data = await run({ page, timeoutMs });

    return {
      inputUrl: url.toString(),
      finalUrl,
      status,
      durationMs: Date.now() - startedAt,
      ...data,
    };
  } catch (error) {
    if (error instanceof ScanError) throw error;
    throw new ScanError(
      `The browser could not inspect the page. ${firstLine(error.message)}`,
      502,
    );
  } finally {
    if (context) await context.close().catch(() => {});
  }
}

/**
 * Load a page in Chromium so client-rendered HTML is available, then return the
 * rendered markup. This is the base for Phase 2 form testing.
 */
export async function loadPageInBrowser(input, options) {
  return withBrowserPage(
    input,
    async ({ page }) => {
      const title = await page.title();
      const html = await page.content();
      if (Buffer.byteLength(html, 'utf8') > MAX_BYTES) {
        throw new ScanError('The rendered page is too large to inspect (over 5 MB).', 413);
      }
      return { title, html, htmlLength: html.length };
    },
    options,
  );
}
