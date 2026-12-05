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

const copyStatus = document.querySelector('#copy-status');
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

function copyIcon() {
  const svg = svgIcon();
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('x', '9');
  rect.setAttribute('y', '9');
  rect.setAttribute('width', '11');
  rect.setAttribute('height', '11');
  rect.setAttribute('rx', '2');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1');
  svg.append(rect, path);
  return svg;
}

function checkIcon() {
  const svg = svgIcon();
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M20 6 9 17l-5-5');
  svg.append(path);
  return svg;
}

function formatCheckForClipboard(check) {
  const label = STATUS_LABEL[check.status] ?? check.status;
  const lines = [`${check.title} (${label})`];
  if (check.message) lines.push(check.message);

  check.issues.forEach((issue, index) => {
    lines.push('');
    lines.push(`${index + 1}. ${issue.title} [${issue.severity}]`);
    if (issue.description) lines.push(`   ${issue.description}`);
    if (issue.element) lines.push(`   Element: ${issue.element}`);
    if (issue.recommendation) lines.push(`   Recommendation: ${issue.recommendation}`);
    if (issue.code) lines.push(`   Suggested: ${issue.code}`);
  });

  return lines.join('\n');
}

async function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy path below.
    }
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    document.body.append(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

function createCopyButton(check) {
  const copyButton = el('button', 'copy-button');
  copyButton.type = 'button';
  copyButton.title = 'Copy issues';
  copyButton.setAttribute('aria-label', `Copy ${check.title} issues`);
  copyButton.append(copyIcon());

  copyButton.addEventListener('click', async () => {
    const copied = await copyToClipboard(formatCheckForClipboard(check));

    if (copied) {
      copyButton.replaceChildren(checkIcon());
      copyButton.classList.add('is-copied');
      copyButton.title = 'Copied';
      copyButton.setAttribute('aria-label', `${check.title} issues copied`);
      copyStatus.textContent = `Copied ${check.title} issues to the clipboard.`;
    } else {
      copyButton.title = 'Copy failed';
      copyButton.setAttribute('aria-label', 'Copy failed');
      copyStatus.textContent = 'Could not copy to the clipboard.';
    }

    window.setTimeout(() => {
      copyButton.replaceChildren(copyIcon());
      copyButton.classList.remove('is-copied');
      copyButton.title = 'Copy issues';
      copyButton.setAttribute('aria-label', `Copy ${check.title} issues`);
    }, 1600);
  });

  return copyButton;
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

  const actions = el('div', 'check-actions');
  const pill = el('span', 'pill', STATUS_LABEL[check.status] ?? check.status);
  pill.dataset.status = check.status;
  actions.append(pill);

  if (check.issues.length) actions.append(createCopyButton(check));

  head.append(actions);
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
