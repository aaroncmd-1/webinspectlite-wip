import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeBrowser } from '../lib/browser.js';
import { discoverFormsInBrowser, summarizeForms } from '../lib/forms.js';

const FIXTURE = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Form discovery fixture</title>
  </head>
  <body>
    <form id="signup" action="/signup" method="post">
      <label for="email">Email address</label>
      <input id="email" name="email" type="email" required />

      <label for="password">Password</label>
      <input
        id="password"
        name="password"
        type="password"
        minlength="8"
        maxlength="64"
        required
      />

      <label>
        Confirm password
        <input name="confirm" type="password" required />
      </label>

      <label for="username">Username</label>
      <input id="username" name="username" pattern="[a-z0-9]{3,12}" />

      <select name="plan" aria-label="Plan">
        <option value="free">Free</option>
        <option value="pro">Pro</option>
      </select>

      <textarea name="notes" placeholder="Anything else?"></textarea>

      <button type="submit">Create account</button>
    </form>

    <form id="search" method="get">
      <input type="search" name="q" aria-label="Search the site" />
      <button type="submit">Search</button>
    </form>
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

function byName(form, name) {
  const field = form.fields.find((item) => item.name === name);
  assert.ok(field, `expected a field named "${name}"`);
  return field;
}

test('discovers forms, labels, constraints, and buttons', async (t) => {
  const { server, port } = await startFixtureServer();

  try {
    const result = await discoverFormsInBrowser(`http://127.0.0.1:${port}/`);
    assert.equal(result.status, 200);
    assert.equal(result.forms.length, 2);

    const signup = result.forms.find((form) => form.id === 'signup');
    assert.ok(signup, 'expected the signup form');
    assert.equal(signup.method, 'POST');
    assert.equal(signup.action, '/signup');
    assert.match(signup.actionUrl, /\/signup$/);
    assert.equal(signup.noValidate, false);
    assert.equal(signup.fieldCount, 6);

    const email = byName(signup, 'email');
    assert.equal(email.type, 'email');
    assert.equal(email.label, 'Email address');
    assert.equal(email.labelSource, 'label-for');
    assert.equal(email.required, true);

    const password = byName(signup, 'password');
    assert.equal(password.minLength, 8);
    assert.equal(password.maxLength, 64);
    assert.equal(password.required, true);

    const confirm = byName(signup, 'confirm');
    assert.equal(confirm.label, 'Confirm password');
    assert.equal(confirm.labelSource, 'wrapping-label');

    const username = byName(signup, 'username');
    assert.equal(username.pattern, '[a-z0-9]{3,12}');

    const plan = byName(signup, 'plan');
    assert.equal(plan.type, 'select');
    assert.equal(plan.label, 'Plan');
    assert.equal(plan.labelSource, 'aria-label');
    assert.equal(plan.options.length, 2);
    assert.equal(plan.options[1].value, 'pro');

    const notes = byName(signup, 'notes');
    assert.equal(notes.type, 'textarea');
    assert.equal(notes.placeholder, 'Anything else?');

    assert.equal(signup.buttons.length, 1);
    assert.equal(signup.buttons[0].text, 'Create account');
    assert.equal(signup.buttons[0].type, 'submit');

    const search = result.forms.find((form) => form.id === 'search');
    assert.ok(search, 'expected the search form');
    assert.equal(search.method, 'GET');
    assert.equal(byName(search, 'q').label, 'Search the site');
    assert.equal(search.buttons[0].text, 'Search');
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

test('summarizes the form inventory', () => {
  const summary = summarizeForms([
    {
      fields: [
        { type: 'email', required: true, label: 'Email' },
        { type: 'password', required: true, label: '' },
      ],
    },
    {
      fields: [
        { type: 'text', required: false, label: 'Name' },
        { type: 'password', required: false, label: 'PIN' },
      ],
    },
  ]);

  assert.deepEqual(summary, {
    totalForms: 2,
    totalFields: 4,
    requiredFields: 2,
    labelledFields: 3,
    unlabelledFields: 1,
    passwordFields: 2,
    emailFields: 1,
  });
});

test('rejects unsupported URLs before launching the browser', async () => {
  await assert.rejects(() => discoverFormsInBrowser('ftp://example.com'), /http/i);
});
