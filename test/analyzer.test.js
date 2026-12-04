import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeHtml } from '../lib/analyzer.js';

const healthyPage = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>A calm and descriptive page title</title>
    <meta name="description" content="A meta description that is comfortably inside the recommended length range for search results." />
  </head>
  <body>
    <h1>Welcome</h1>
    <h2>Section</h2>
    <img src="photo.jpg" alt="A quiet forest path" />
    <a href="/about">About us</a>
    <form>
      <label for="email">Email</label>
      <input id="email" type="email" />
      <button type="submit">Send</button>
    </form>
  </body>
</html>`;

const brokenPage = `<!DOCTYPE html>
<html>
  <head>
    <title>Hi</title>
  </head>
  <body>
    <h2>Jumped straight to two</h2>
    <img src="a.jpg" />
    <a href="#"></a>
    <input type="text" />
    <button></button>
    <div id="dup"></div>
    <div id="dup"></div>
    <font>old</font>
  </body>
</html>`;

function checkById(report, id) {
  const found = report.checks.find((item) => item.id === id);
  assert.ok(found, `expected a check with id "${id}"`);
  return found;
}

test('healthy page passes the core checks', () => {
  const report = analyzeHtml(healthyPage, { url: 'https://example.com' });

  assert.equal(report.summary.totalChecks, report.checks.length);
  assert.equal(report.summary.failed, 0);
  assert.equal(checkById(report, 'page-title').status, 'pass');
  assert.equal(checkById(report, 'meta-description').status, 'pass');
  assert.equal(checkById(report, 'html-lang').status, 'pass');
  assert.equal(checkById(report, 'images-alt').status, 'pass');
  assert.equal(checkById(report, 'headings').status, 'pass');
  assert.equal(checkById(report, 'form-labels').status, 'pass');
  assert.equal(checkById(report, 'button-names').status, 'pass');
});

test('detects missing document basics', () => {
  const report = analyzeHtml(brokenPage);

  assert.equal(checkById(report, 'page-title').status, 'warn'); // "Hi" is short
  assert.equal(checkById(report, 'meta-description').status, 'warn');
  assert.equal(checkById(report, 'html-lang').status, 'fail');
  assert.equal(checkById(report, 'charset').status, 'warn');
  assert.equal(checkById(report, 'viewport').status, 'warn');
});

test('detects image, heading, form, and button problems', () => {
  const report = analyzeHtml(brokenPage);

  assert.equal(checkById(report, 'images-alt').status, 'fail');
  assert.equal(checkById(report, 'headings').status, 'warn'); // no h1
  assert.equal(checkById(report, 'heading-order').status, 'warn'); // h2 first
  assert.equal(checkById(report, 'form-labels').status, 'fail');
  assert.equal(checkById(report, 'button-names').status, 'fail');
});

test('detects link, id, and deprecated element problems', () => {
  const report = analyzeHtml(brokenPage);

  assert.equal(checkById(report, 'link-targets').status, 'warn'); // href="#"
  assert.equal(checkById(report, 'link-names').status, 'fail'); // empty link
  assert.equal(checkById(report, 'duplicate-ids').status, 'warn');
  assert.equal(checkById(report, 'deprecated-tags').status, 'warn');
});

test('summary counts line up with the checks', () => {
  const report = analyzeHtml(brokenPage);
  const { summary } = report;

  assert.equal(summary.totalChecks, summary.passed + summary.warnings + summary.failed);
  const issueTotal = report.checks.reduce((sum, item) => sum + item.issues.length, 0);
  assert.equal(summary.issues, issueTotal);
});

test('includes the scanned URL and a timestamp', () => {
  const report = analyzeHtml(healthyPage, { url: 'https://example.com/page' });

  assert.equal(report.url, 'https://example.com/page');
  assert.ok(!Number.isNaN(new Date(report.scannedAt).getTime()));
});
