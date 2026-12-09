import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeHtml } from './lib/analyzer.js';
import { fetchPage, ScanError } from './lib/fetchPage.js';
import { closeBrowser, loadPageInBrowser } from './lib/browser.js';
import { discoverFormsInBrowser, summarizeForms } from './lib/forms.js';
import { testFormValidationInBrowser } from './lib/formValidation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');

export const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use(express.static(publicDir, { extensions: ['html'] }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, phase: 2, day: 3 });
});

app.post('/api/scan', async (req, res) => {
  try {
    const engine = req.body?.engine === 'browser' ? 'browser' : 'http';
    const page =
      engine === 'browser'
        ? await loadPageInBrowser(req.body?.url)
        : await fetchPage(req.body?.url);

    const report = analyzeHtml(page.html, { url: page.finalUrl });
    res.json({
      ...report,
      engine,
      httpStatus: page.status ?? null,
      durationMs: page.durationMs ?? null,
    });
  } catch (error) {
    if (error instanceof ScanError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    console.error('[scan] unexpected error:', error);
    res.status(500).json({ error: 'Something went wrong while inspecting the page.' });
  }
});

app.post('/api/forms', async (req, res) => {
  try {
    const result = await discoverFormsInBrowser(req.body?.url);
    res.json({
      url: result.finalUrl,
      finalUrl: result.finalUrl,
      status: result.status,
      durationMs: result.durationMs,
      summary: summarizeForms(result.forms),
      forms: result.forms,
    });
  } catch (error) {
    if (error instanceof ScanError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    console.error('[forms] unexpected error:', error);
    res.status(500).json({ error: 'Something went wrong while discovering forms.' });
  }
});

app.post('/api/forms/validate', async (req, res) => {
  try {
    const result = await testFormValidationInBrowser(req.body?.url);
    res.json({
      url: result.finalUrl,
      finalUrl: result.finalUrl,
      status: result.status,
      durationMs: result.durationMs,
      summary: result.summary,
      issues: result.issues,
      forms: result.forms,
    });
  } catch (error) {
    if (error instanceof ScanError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    console.error('[forms] unexpected error:', error);
    res.status(500).json({ error: 'Something went wrong while testing the forms.' });
  }
});

// Unknown API routes should return JSON rather than the static 404 page.
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

app.use((error, _req, res, _next) => {
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Request body must be valid JSON.' });
    return;
  }
  console.error('[server] unexpected error:', error);
  res.status(500).json({ error: 'Unexpected server error.' });
});

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, () => {
    console.log(`WebInspect Lite running at http://localhost:${port}`);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, closing the browser and server...`);
    server.close();
    await closeBrowser();
    process.exit(0);
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}
