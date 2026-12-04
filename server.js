import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeHtml } from './lib/analyzer.js';
import { fetchPage, ScanError } from './lib/fetchPage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');

export const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use(express.static(publicDir, { extensions: ['html'] }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, phase: 1 });
});

app.post('/api/scan', async (req, res) => {
  try {
    const page = await fetchPage(req.body?.url);
    const report = analyzeHtml(page.html, { url: page.finalUrl });
    res.json(report);
  } catch (error) {
    if (error instanceof ScanError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    console.error('[scan] unexpected error:', error);
    res.status(500).json({ error: 'Something went wrong while inspecting the page.' });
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
  app.listen(port, () => {
    console.log(`WebInspect Lite running at http://localhost:${port}`);
  });
}
