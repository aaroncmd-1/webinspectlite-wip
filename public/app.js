const form = document.querySelector('#scan-form');
const input = document.querySelector('#url');
const button = document.querySelector('#scan-button');
const statusLine = document.querySelector('#status');
const results = document.querySelector('#results');
const summary = document.querySelector('#summary');
const checks = document.querySelector('#checks');
const resultsMeta = document.querySelector('#results-meta');
const rescan = document.querySelector('#rescan');

const STATUS_LABEL = { pass: 'Passed', warn: 'Review', fail: 'Fix' };
const STATUS_ORDER = { fail: 0, warn: 1, pass: 2 };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setStatus(message, tone = 'neutral') {
  statusLine.textContent = message;
  if (tone === 'neutral') statusLine.removeAttribute('data-tone');
  else statusLine.dataset.tone = tone;
}

function setLoading(loading) {
  button.disabled = loading;
  form.classList.toggle('is-loading', loading);
  input.readOnly = loading;
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function renderSummary(data) {
  summary.replaceChildren();

  const cards = [
    { value: data.summary.totalChecks, label: 'Checks run', tone: 'neutral' },
    { value: data.summary.passed, label: 'Passed', tone: 'pass' },
    { value: data.summary.warnings, label: 'Need reviewing', tone: 'warn' },
    { value: data.summary.failed, label: 'Need fixing', tone: 'fail' },
  ];

  for (const card of cards) {
    const article = el('article', 'summary-card');
    article.dataset.tone = card.tone;
    article.append(el('span', 'value', String(card.value)), el('span', 'label', card.label));
    summary.append(article);
  }
}

function renderIssue(issue) {
  const item = el('li', 'issue');

  const title = el('div', 'issue-title');
  const dot = el('span', 'severity-dot');
  dot.dataset.severity = issue.severity;
  dot.setAttribute('aria-hidden', 'true');
  title.append(dot, el('span', null, issue.title));
  item.append(title);

  if (issue.description) item.append(el('p', null, issue.description));
  if (issue.element) {
    const pre = el('pre');
    pre.append(el('code', null, issue.element));
    item.append(pre);
  }
  if (issue.recommendation) {
    item.append(el('p', 'recommendation', issue.recommendation));
  }
  if (issue.code) {
    const pre = el('pre');
    pre.append(el('code', null, issue.code));
    item.append(pre);
  }

  return item;
}

function buildIssueList(issues) {
  const list = el('ul', 'issue-list');
  const visible = issues.slice(0, 8);
  for (const issue of visible) list.append(renderIssue(issue));
  return { list, hiddenCount: issues.length - visible.length };
}

function renderCheck(check) {
  const card = el('article', 'check-card');
  card.dataset.status = check.status;

  const head = el('div', 'check-head');
  head.append(el('h3', null, check.title));
  const pill = el('span', 'pill', STATUS_LABEL[check.status] ?? check.status);
  pill.dataset.status = check.status;
  head.append(pill);
  card.append(head);

  if (check.message) card.append(el('p', 'check-message', check.message));

  if (check.issues.length) {
    const { list, hiddenCount } = buildIssueList(check.issues);
    const moreNote =
      hiddenCount > 0
        ? el('p', 'more-note', `+${hiddenCount} more similar issue(s) not shown.`)
        : null;

    if (check.issues.length === 1) {
      card.append(list);
      if (moreNote) card.append(moreNote);
    } else {
      const details = el('details', 'issues-accordion');
      const summary = el('summary', 'issues-summary');
      summary.append(el('span', null, `${check.issues.length} issues`));
      const chevron = el('span', 'chevron');
      chevron.setAttribute('aria-hidden', 'true');
      summary.append(chevron);
      details.append(summary, list);
      if (moreNote) details.append(moreNote);
      card.append(details);
    }
  }

  return card;
}

function renderPassedGroup(passedChecks) {
  const details = el('details', 'issues-accordion passed-accordion');

  const summary = el('summary', 'issues-summary');
  const count = passedChecks.length;
  summary.append(el('span', null, `${count} check${count === 1 ? '' : 's'} passed`));
  const chevron = el('span', 'chevron');
  chevron.setAttribute('aria-hidden', 'true');
  summary.append(chevron);

  const list = el('ul', 'passed-list');
  for (const check of passedChecks) {
    const row = el('li', 'passed-row');
    row.append(el('span', 'passed-row-title', check.title));
    if (check.message) row.append(el('span', 'passed-row-message', check.message));
    const pill = el('span', 'pill', STATUS_LABEL.pass);
    pill.dataset.status = 'pass';
    row.append(pill);
    list.append(row);
  }

  details.append(summary, list);
  return details;
}

function renderResults(data) {
  renderSummary(data);

  const sorted = [...data.checks].sort(
    (a, b) => (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3),
  );
  const active = sorted.filter((check) => check.status !== 'pass');
  const passed = sorted.filter((check) => check.status === 'pass');

  const nodes = active.map(renderCheck);
  if (passed.length) nodes.push(renderPassedGroup(passed));
  checks.replaceChildren(...nodes);

  const scanned = formatTime(data.scannedAt);
  resultsMeta.textContent = scanned
    ? `${data.url} · scanned ${scanned} · ${data.summary.issues} issue(s) found`
    : `${data.url} · ${data.summary.issues} issue(s) found`;

  results.hidden = false;
  results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const url = input.value.trim();
  if (!url) {
    setStatus('Enter a URL to inspect.', 'error');
    input.focus();
    return;
  }

  setLoading(true);
  setStatus('Reading the page and running checks…');
  results.hidden = true;

  try {
    const response = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || `The scan failed (HTTP ${response.status}).`);
    }

    renderResults(data);
    setStatus('Scan complete.');
  } catch (error) {
    setStatus(error.message || 'Something went wrong. Please try again.', 'error');
  } finally {
    setLoading(false);
  }
});

rescan.addEventListener('click', () => {
  input.focus();
  input.select();
  results.hidden = true;
  setStatus('');
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
