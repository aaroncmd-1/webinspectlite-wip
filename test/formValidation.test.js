import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeBrowser } from '../lib/browser.js';
import {
  buildFieldProbes,
  classifyProbe,
  compilePattern,
  findMarkupIssues,
  testFormValidationInBrowser,
} from '../lib/formValidation.js';

const FIXTURE = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Validation fixture</title>
  </head>
  <body>
    <form id="signup" action="/signup" method="post">
      <label for="email">Email</label>
      <input id="email" name="email" type="email" required />

      <label for="password">Password</label>
      <input id="password" name="password" type="password" minlength="8" required />

      <label for="handle">Handle</label>
      <input id="handle" name="handle" type="text" pattern="[a-z0-9]{3,12}" />

      <label for="qty">Quantity</label>
      <input id="qty" name="qty" type="number" min="1" max="10" step="2" />

      <label for="notes">Notes</label>
      <textarea id="notes" name="notes" maxlength="20"></textarea>

      <label><input type="checkbox" name="terms" required /> I agree</label>

      <label for="country">Country</label>
      <select id="country" name="country" required>
        <option value="">Choose one</option>
        <option value="gb">United Kingdom</option>
        <option value="fr">France</option>
      </select>

      <button type="submit">Join</button>
    </form>

    <form id="loose" novalidate>
      <input name="emailAgain" type="email" required />
      <button type="submit">Send</button>
    </form>

    <form id="odd-pattern">
      <label for="code">Code</label>
      <input id="code" name="code" pattern="[a-" />
    </form>

    <form id="skip-button">
      <label for="city">City</label>
      <input id="city" name="city" required />
      <button type="submit" formnovalidate>Go</button>
    </form>
  </body>
</html>`;

async function startFixtureServer(body = FIXTURE) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url });
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, requests, port: server.address().port };
}

async function closeServer(server) {
  await new Promise((resolve) => server.close(resolve));
}

function skipIfNoBrowser(error, t) {
  if (/Executable doesn't exist|Failed to launch|browserType\.launch/i.test(error.message)) {
    t.skip('Chromium is not installed; run "npx playwright install chromium".');
    return true;
  }
  return false;
}

test('passes a form that enforces its constraints', async (t) => {
  const { server, requests, port } = await startFixtureServer();

  try {
    const result = await testFormValidationInBrowser(`http://127.0.0.1:${port}/`);
    const signup = result.forms.find((form) => form.id === 'signup');
    assert.ok(signup, 'expected the signup form');

    assert.equal(result.summary.failed, 0, JSON.stringify(signup.issues, null, 2));
    assert.deepEqual(
      signup.issues.map((issue) => issue.rule),
      [],
    );
    assert.equal(signup.fields.every((field) => field.passed), true);

    const rules = signup.fields.flatMap((field) => field.probes.map((probe) => probe.rule));
    for (const expected of ['required', 'type', 'pattern', 'min', 'max', 'step', 'minlength', 'maxlength']) {
      assert.ok(rules.includes(expected), `expected a ${expected} probe`);
    }

    const email = signup.fields.find((field) => field.name === 'email');
    assert.ok(email.probes.some((probe) => probe.rule === 'required' && probe.passed));
    assert.ok(email.probes.some((probe) => probe.rule === 'type' && probe.expect === 'invalid'));

    const notes = signup.fields.find((field) => field.name === 'notes');
    const truncation = notes.probes.find((probe) => probe.rule === 'maxlength');
    assert.equal(truncation.passed, true);
    assert.match(truncation.observed, /20 characters/);

    // No submission or navigation happened: only the initial page load.
    assert.deepEqual(requests, [{ method: 'GET', url: '/' }]);
  } catch (error) {
    if (skipIfNoBrowser(error, t)) return;
    throw error;
  } finally {
    await closeBrowser();
    await closeServer(server);
  }
});

test('reports forms that switch validation off and patterns that cannot parse', async (t) => {
  const { server, port } = await startFixtureServer();

  try {
    const result = await testFormValidationInBrowser(`http://127.0.0.1:${port}/`);

    const loose = result.forms.find((form) => form.id === 'loose');
    assert.ok(loose.fields.every((field) => field.probes.length === 0), 'novalidate forms are not probed');
    assert.ok(result.issues.some((issue) => issue.formId === 'loose' && issue.rule === 'novalidate'));

    assert.ok(
      result.issues.some((issue) => issue.formId === 'skip-button' && issue.rule === 'novalidate'),
    );

    const pattern = result.issues.find((issue) => issue.rule === 'pattern-invalid');
    assert.ok(pattern, 'expected an unreadable pattern to be reported');
    assert.equal(pattern.fieldName, 'code');
    assert.match(pattern.message, /cannot read/i);

    // The unreadable pattern is a review note, not a failed probe.
    assert.equal(result.summary.failed, 0);
  } catch (error) {
    if (skipIfNoBrowser(error, t)) return;
    throw error;
  } finally {
    await closeBrowser();
    await closeServer(server);
  }
});

test('sees a form rendered by JavaScript', async (t) => {
  const body = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Injected form</title></head>
  <body>
    <div id="app"></div>
    <script>
      setTimeout(() => {
        document.getElementById('app').innerHTML =
          '<form id="late"><label for="name">Name</label>' +
          '<input id="name" name="name" required /></form>';
      }, 50);
    </script>
  </body>
</html>`;

  const { server, requests, port } = await startFixtureServer(body);

  try {
    const result = await testFormValidationInBrowser(`http://127.0.0.1:${port}/`);
    assert.equal(result.forms.length, 1);
    assert.equal(result.forms[0].id, 'late');
    assert.equal(result.summary.failed, 0);
    assert.ok(result.forms[0].fields[0].probes.length > 0);
    assert.deepEqual(requests, [{ method: 'GET', url: '/' }]);
  } catch (error) {
    if (skipIfNoBrowser(error, t)) return;
    throw error;
  } finally {
    await closeBrowser();
    await closeServer(server);
  }
});

test('builds probes only for constraints the browser can enforce', () => {
  const email = {
    tag: 'input',
    type: 'email',
    name: 'email',
    label: 'Email',
    required: true,
    nativeRequired: true,
    disabled: false,
    readOnly: false,
    pattern: '',
    minLength: null,
    maxLength: null,
    min: null,
    max: null,
    step: null,
    options: [],
  };

  const probes = buildFieldProbes(email);
  assert.deepEqual(
    probes.map((probe) => `${probe.rule}:${probe.expect}:${probe.targetFlag ?? ''}`),
    ['required:invalid:valueMissing', 'type:invalid:typeMismatch', 'type:valid:', 'required:valid:'],
  );

  assert.deepEqual(buildFieldProbes({ ...email, readOnly: true }), []);
  assert.deepEqual(buildFieldProbes({ ...email, disabled: true }), []);
  assert.deepEqual(buildFieldProbes({ ...email, type: 'range', required: false }), []);

  // aria-required is not something the browser enforces.
  assert.deepEqual(
    buildFieldProbes({ ...email, nativeRequired: false, required: true }).filter(
      (probe) => probe.rule === 'required',
    ),
    [],
  );

  const number = {
    ...email,
    type: 'number',
    nativeRequired: false,
    required: false,
    min: '1',
    max: '10',
    step: '2',
  };
  assert.deepEqual(
    buildFieldProbes(number).map((probe) => `${probe.rule}:${probe.value}`),
    ['min:0', 'max:11', 'step:2'],
  );
});

test('pattern compilation matches the way browsers anchor patterns', () => {
  const anchored = compilePattern('[a-z]{3}');
  assert.equal(anchored.regex.test('abc'), true);
  assert.equal(anchored.regex.test('abcd'), false, 'patterns are anchored by the browser');

  assert.ok(compilePattern('[a-').error);
  assert.equal(
    findMarkupIssues({ pattern: '[a-', type: 'text', label: 'Code' })[0].rule,
    'pattern-invalid',
  );
  assert.deepEqual(findMarkupIssues({ pattern: '[a-z]+', type: 'text', label: 'Code' }), []);
  assert.deepEqual(findMarkupIssues({ pattern: '', type: 'text', label: 'Code' }), []);

  // Attributes the browser silently ignores are reported, not "tested".
  assert.equal(
    findMarkupIssues({ pattern: '[0-9]+', type: 'number', label: 'Code' })[0].rule,
    'pattern-unsupported',
  );
  assert.equal(
    findMarkupIssues({ pattern: '', type: 'text', min: '2', label: 'Code' })[0].rule,
    'range-unsupported',
  );
  assert.equal(
    findMarkupIssues({ pattern: '', type: 'number', minLength: 4, label: 'Code' })[0].rule,
    'length-unsupported',
  );
});

test('explains failed probes in friendly language', () => {
  const field = { label: 'Email', name: 'email', type: 'email' };

  const missed = classifyProbe(
    { rule: 'required', expect: 'invalid', targetFlag: 'valueMissing', value: '' },
    { value: '', valid: true, flags: [], message: '' },
    field,
  );
  assert.equal(missed.passed, false);
  assert.equal(missed.severity, 'serious');
  assert.match(missed.message, /required/);

  const tooLong = classifyProbe(
    { rule: 'maxlength', expect: 'truncated', maxLength: 5 },
    { value: 'abcdefgh', valid: true, flags: [], message: '' },
    field,
  );
  assert.equal(tooLong.passed, false);
  assert.match(tooLong.message, /8 characters/);

  const overStrict = classifyProbe(
    { rule: 'type', expect: 'valid', value: 'user@example.com' },
    { value: 'user@example.com', valid: false, flags: ['customError'], message: '' },
    field,
  );
  assert.equal(overStrict.passed, false);
  assert.equal(overStrict.severity, 'minor');
  assert.match(overStrict.message, /looks like it should be fine/);

  const skipped = classifyProbe(
    { rule: 'required', expect: 'invalid' },
    { skipped: true },
    field,
  );
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.passed, true);
});

test('rejects unsupported URLs before launching the browser', async () => {
  await assert.rejects(() => testFormValidationInBrowser('ftp://example.com'), /http/i);
});
