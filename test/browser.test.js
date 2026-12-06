import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeBrowser, loadPageInBrowser } from '../lib/browser.js';

const FIXTURE = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Browser fixture</title>
  </head>
  <body>
    <div id="app">placeholder</div>
    <script>
      setTimeout(() => {
        document.getElementById('app').textContent = 'Rendered by JavaScript';
      }, 50);
    </script>
  </body>
</html>`;

async function startFixtureServer() {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(FIXTURE);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: server.address().port };
}

test('loads a page in Chromium and returns the rendered HTML', async (t) => {
  const { server, port } = await startFixtureServer();

  try {
    const page = await loadPageInBrowser(`http://127.0.0.1:${port}/`);
    assert.equal(page.status, 200);
    assert.equal(page.title, 'Browser fixture');
    assert.match(page.html, /Rendered by JavaScript/);
    assert.ok(page.durationMs >= 0);
    assert.ok(page.htmlLength > 0);
  } catch (error) {
    if (/Executable doesn't exist|Failed to launch|browserType\.launch/i.test(error.message)) {
      t.skip('Chromium is not installed; run "npx playwright install chromium".');
      return;
    }
    throw error;
  } finally {
    await closeBrowser();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('rejects unsupported URLs before launching the browser', async () => {
  await assert.rejects(() => loadPageInBrowser('ftp://example.com'), /http/i);
});
