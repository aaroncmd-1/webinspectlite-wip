import * as cheerio from 'cheerio';

/**
 * Phase 1 inspection rules.
 *
 * Every rule returns one "check" with a status of pass / warn / fail and an
 * optional list of issues. The analyzer is intentionally dependency-light and
 * synchronous so it can be unit tested without a network or a browser.
 */

const MAX_SNIPPET = 240;

function truncate(value, max = MAX_SNIPPET) {
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function textOf($, node) {
  return $(node).text().replace(/\s+/g, ' ').trim();
}

/**
 * Best-effort accessible name for a link or button.
 */
function accessibleName($, node) {
  const $node = $(node);

  const ariaLabel = $node.attr('aria-label');
  if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();

  const labelledBy = $node.attr('aria-labelledby');
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => $('[id]').filter((_, el) => $(el).attr('id') === id).text())
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) return text;
  }

  const title = $node.attr('title');
  if (title && title.trim()) return title.trim();

  const text = textOf($, node);
  if (text) return text;

  const alt = $node
    .find('img[alt]')
    .toArray()
    .map((img) => $(img).attr('alt'))
    .join(' ')
    .trim();
  if (alt) return alt;

  if ($node.is('input')) {
    const value = $node.attr('value');
    if (value && value.trim()) return value.trim();
  }

  return '';
}

function hasAssociatedLabel($, node) {
  const $node = $(node);

  if ($node.attr('aria-label')?.trim()) return true;
  if ($node.attr('aria-labelledby')?.trim()) return true;
  if ($node.attr('title')?.trim()) return true;
  if ($node.closest('label').length > 0) return true;

  const id = $node.attr('id');
  if (id) {
    return (
      $('label')
        .filter((_, label) => $(label).attr('for') === id)
        .length > 0
    );
  }

  return false;
}

function check(id, title, category, status, message, issues = []) {
  return { id, title, category, status, message, issues };
}

export function analyzeHtml(html, { url = null } = {}) {
  const $ = cheerio.load(html);
  const snippet = (node) => truncate($.html(node));
  const checks = [];

  // --- Document basics -----------------------------------------------------
  {
    const title = $('head title').first().text().trim();
    const issues = [];
    let status = 'pass';
    let message = 'A page title is present.';

    if (!title) {
      status = 'fail';
      message = 'No page title was found.';
      issues.push({
        severity: 'error',
        title: 'Missing page title',
        description: 'Search engines and browser tabs rely on the page title.',
        recommendation:
          "Give your page a unique, descriptive <title> inside <head> — it's a lovely first impression in every tab and search result.",
        element: null,
        code: '<title>Descriptive page title</title>',
      });
    } else if (title.length < 10) {
      status = 'warn';
      message = `The title is very short (${title.length} characters).`;
      issues.push({
        severity: 'warning',
        title: 'Page title is too short',
        description: 'Short titles give users and search engines little context.',
        recommendation:
          'Aim for a comfortable 10–60 characters; a little more detail will help your title shine.',
        element: null,
        code: `<title>${truncate(title, 80)}</title>`,
      });
    } else if (title.length > 60) {
      status = 'warn';
      message = `The title is long (${title.length} characters) and may be truncated.`;
      issues.push({
        severity: 'warning',
        title: 'Page title is too long',
        description: 'Search results often truncate titles after about 60 characters.',
        recommendation:
          'Try trimming the title to under 60 characters so the whole message can shine without being cut off.',
        element: null,
        code: `<title>${truncate(title, 80)}</title>`,
      });
    }

    checks.push(check('page-title', 'Page title', 'Document', status, message, issues));
  }

  {
    const meta = $('meta[name="description"]').first();
    const content = meta.attr('content')?.trim() ?? '';
    const issues = [];
    let status = 'pass';
    let message = 'A meta description is present.';

    if (!meta.length || !content) {
      status = 'warn';
      message = 'No meta description was found — worth a look.';
      issues.push({
        severity: 'warning',
        title: 'Missing meta description',
        description: 'A meta description summarises the page in search results.',
        recommendation:
          'Consider adding a short, inviting meta description (about 50–160 characters) to give search visitors a friendly preview.',
        element: meta.length ? snippet(meta) : null,
        code: '<meta name="description" content="A short summary of this page." />',
      });
    } else if (content.length < 50) {
      status = 'warn';
      message = `The meta description is short (${content.length} characters).`;
      issues.push({
        severity: 'warning',
        title: 'Meta description is short',
        description: 'Short descriptions may be less useful in search results.',
        recommendation:
          'Aim for a comfortable 50–160 characters — a touch more context will make it more inviting.',
        element: snippet(meta),
        code: null,
      });
    } else if (content.length > 160) {
      status = 'warn';
      message = `The meta description is long (${content.length} characters) and may be truncated.`;
      issues.push({
        severity: 'warning',
        title: 'Meta description is long',
        description: 'Search engines often truncate descriptions after about 160 characters.',
        recommendation:
          'Try keeping it under about 160 characters so it reads cleanly without being clipped.',
        element: snippet(meta),
        code: null,
      });
    }

    checks.push(
      check('meta-description', 'Meta description', 'Document', status, message, issues),
    );
  }

  {
    const lang = $('html').attr('lang')?.trim() ?? '';
    const issues = [];
    let status = 'pass';
    let message = 'The document language is declared.';

    if (!lang) {
      status = 'fail';
      message = 'The <html> element has no lang attribute.';
      issues.push({
        severity: 'error',
        title: 'Missing document language',
        description: 'Screen readers use the language to pronounce content correctly.',
        recommendation:
          'A quick win: add a lang attribute to <html> (for example lang="en") so screen readers can pronounce your words with confidence.',
        element: '<html>',
        code: '<html lang="en">',
      });
    }

    checks.push(check('html-lang', 'Document language', 'Accessibility', status, message, issues));
  }

  {
    const charset = $('meta[charset]').first();
    const httpEquiv = $('meta[http-equiv="content-type" i]').first();
    const hasCharset =
      charset.length > 0 || /charset=/i.test(httpEquiv.attr('content') ?? '');
    const issues = [];
    let status = 'pass';
    let message = 'A character encoding is declared.';

    if (!hasCharset) {
      status = 'warn';
      message = 'No character encoding was declared.';
      issues.push({
        severity: 'warning',
        title: 'Missing character encoding',
        description: 'Without a declared encoding, some characters may render incorrectly.',
        recommendation:
          'Pop <meta charset="utf-8"> at the top of <head> and every character will render just as you intended.',
        element: null,
        code: '<meta charset="utf-8" />',
      });
    }

    checks.push(check('charset', 'Character encoding', 'Document', status, message, issues));
  }

  {
    const viewport = $('meta[name="viewport"]').first();
    const issues = [];
    let status = 'pass';
    let message = 'A viewport meta tag is present.';

    if (!viewport.length) {
      status = 'warn';
      message = 'No viewport meta tag was found.';
      issues.push({
        severity: 'warning',
        title: 'Missing viewport meta tag',
        description: 'Mobile browsers may render the page at a desktop width.',
        recommendation:
          'Add a responsive viewport meta tag inside <head> and your page will feel right at home on phones and tablets.',
        element: null,
        code: '<meta name="viewport" content="width=device-width, initial-scale=1" />',
      });
    }

    checks.push(check('viewport', 'Mobile viewport', 'Document', status, message, issues));
  }

  // --- Images --------------------------------------------------------------
  {
    const images = $('img').toArray();
    const missingAlt = images.filter((img) => $(img).attr('alt') === undefined);
    const issues = missingAlt.map((img) => ({
      severity: 'error',
      title: 'Image without alt text',
      description: 'Images need alternative text so screen reader users understand them.',
      recommendation:
        'Add a short, descriptive alt attribute — or alt="" for purely decorative images — so everyone can enjoy the full picture.',
      element: snippet(img),
      code: null,
    }));
    const status = missingAlt.length ? 'fail' : 'pass';
    const message = missingAlt.length
      ? `${missingAlt.length} of ${images.length} image(s) are missing alt text.`
      : images.length
        ? `All ${images.length} image(s) have an alt attribute.`
        : 'No images were found on this page.';

    checks.push(check('images-alt', 'Image alternative text', 'Accessibility', status, message, issues));
  }

  // --- Headings ------------------------------------------------------------
  {
    const headings = $('h1, h2, h3, h4, h5, h6').toArray();
    const h1s = headings.filter((h) => $(h).is('h1'));
    const issues = [];
    let status = 'pass';
    let message = `Found ${headings.length} heading(s).`;

    if (h1s.length === 0) {
      status = 'warn';
      message = 'No <h1> heading was found — worth a look.';
      issues.push({
        severity: 'warning',
        title: 'Missing main heading',
        description: 'A top-level heading gives the page a clear subject.',
        recommendation:
          "Give the page one clear <h1> that captures its subject; it's a gentle anchor for readers and search engines alike.",
        element: null,
        code: '<h1>Page subject</h1>',
      });
    } else if (h1s.length > 1) {
      status = 'warn';
      message = `Found ${h1s.length} <h1> headings.`;
      issues.push({
        severity: 'warning',
        title: 'Multiple main headings',
        description: 'Several <h1> elements can make the document outline ambiguous.',
        recommendation:
          'Let a single <h1> take the lead, then let <h2>–<h6> carry the supporting sections.',
        element: null,
        code: null,
      });
    }

    checks.push(check('headings', 'Heading structure', 'Structure', status, message, issues));
  }

  {
    const headings = $('h1, h2, h3, h4, h5, h6').toArray();
    const issues = [];
    let previousLevel = 0;

    if (headings.length && Number(headings[0].tagName.slice(1)) > 1) {
      const level = Number(headings[0].tagName.slice(1));
      issues.push({
        severity: 'warning',
        title: 'Document starts below the top heading level',
        description: `The first heading is <h${level}>, so the outline begins partway down.`,
        recommendation:
          'Start the page outline with an <h1> — it gives the whole document a warm, clear welcome.',
        element: snippet(headings[0]),
        code: null,
      });
    }

    for (const heading of headings) {
      const level = Number(heading.tagName.slice(1));
      if (previousLevel && level - previousLevel > 1) {
        issues.push({
          severity: 'warning',
          title: 'Skipped heading level',
          description: `A <h${level}> follows a <h${previousLevel}> without the levels in between.`,
          recommendation:
            "Keep heading levels in order (h2 → h3 → h4) for a calm, predictable outline that's easy to follow.",
          element: snippet(heading),
          code: null,
        });
      }
      previousLevel = level;
    }

    const status = issues.length ? 'warn' : 'pass';
    const message = issues.length
      ? `${issues.length} heading level jump(s) found.`
      : 'Heading levels are sequential.';

    checks.push(check('heading-order', 'Heading order', 'Structure', status, message, issues));
  }

  // --- Links ---------------------------------------------------------------
  {
    const links = $('a').toArray();
    const issues = [];

    for (const link of links) {
      const href = $(link).attr('href');
      const trimmed = href?.trim() ?? '';

      if (href === undefined || trimmed === '') {
        issues.push({
          severity: 'warning',
          title: 'Link without a destination',
          description: 'The link has no usable href value.',
          recommendation:
            'Point the link somewhere real, or use a <button> for actions — that keeps expectations clear and kind.',
          element: snippet(link),
          code: null,
        });
      } else if (trimmed === '#') {
        issues.push({
          severity: 'warning',
          title: 'Placeholder link',
          description: 'An href="#" link usually indicates unfinished navigation.',
          recommendation:
            'Swap the placeholder for a real URL or a button, and the link will feel complete.',
          element: snippet(link),
          code: null,
        });
      } else if (/^javascript:/i.test(trimmed)) {
        issues.push({
          severity: 'warning',
          title: 'JavaScript link',
          description: 'javascript: URLs break expected link behaviour and are hard to maintain.',
          recommendation:
            'A real URL with an event handler (or a <button>) will behave more gracefully for everyone.',
          element: snippet(link),
          code: null,
        });
      }
    }

    const status = issues.length ? 'warn' : 'pass';
    const message = issues.length
      ? `${issues.length} of ${links.length} link(s) have questionable destinations.`
      : links.length
        ? `All ${links.length} link(s) have a destination.`
        : 'No links were found on this page.';

    checks.push(check('link-targets', 'Link destinations', 'Links', status, message, issues));
  }

  {
    const links = $('a').toArray();
    const unnamed = links.filter((link) => !accessibleName($, link));
    const issues = unnamed.map((link) => ({
      severity: 'error',
      title: 'Link without an accessible name',
      description: 'Screen reader users need text that describes where a link goes.',
      recommendation:
        'Add a little link text, an aria-label, or alt text on the linked image so every visitor knows where it leads.',
      element: snippet(link),
      code: null,
    }));
    const status = unnamed.length ? 'fail' : 'pass';
    const message = unnamed.length
      ? `${unnamed.length} link(s) have no accessible name.`
      : links.length
        ? 'All links have an accessible name.'
        : 'No links were found on this page.';

    checks.push(check('link-names', 'Link names', 'Accessibility', status, message, issues));
  }

  // --- Forms ---------------------------------------------------------------
  {
    const fields = $(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea',
    ).toArray();
    const unlabeled = fields.filter((field) => !hasAssociatedLabel($, field));
    const issues = unlabeled.map((field) => ({
      severity: 'error',
      title: 'Form field without a label',
      description: 'Labels tell users, and assistive technology, what a field expects.',
      recommendation:
        'Add a <label for="…">, wrap the field in a label, or use aria-label — a small touch that makes forms feel welcoming.',
      element: snippet(field),
      code: null,
    }));
    const status = unlabeled.length ? 'fail' : 'pass';
    const message = unlabeled.length
      ? `${unlabeled.length} of ${fields.length} field(s) have no label.`
      : fields.length
        ? `All ${fields.length} field(s) are labelled.`
        : 'No form fields were found on this page.';

    checks.push(check('form-labels', 'Form field labels', 'Forms', status, message, issues));
  }

  // --- Buttons -------------------------------------------------------------
  {
    const buttons = $('button').toArray();
    const unnamed = buttons.filter((button) => !accessibleName($, button));
    const issues = unnamed.map((button) => ({
      severity: 'error',
      title: 'Button without an accessible name',
      description: 'A button with no text is announced only as “button”.',
      recommendation:
        "Give the button visible text, an aria-label, or alt text on its icon so it's easy to understand at a glance.",
      element: snippet(button),
      code: null,
    }));
    const status = unnamed.length ? 'fail' : 'pass';
    const message = unnamed.length
      ? `${unnamed.length} of ${buttons.length} button(s) have no accessible name.`
      : buttons.length
        ? `All ${buttons.length} button(s) have an accessible name.`
        : 'No buttons were found on this page.';

    checks.push(check('button-names', 'Button names', 'Accessibility', status, message, issues));
  }

  // --- Structure -----------------------------------------------------------
  {
    const seen = new Map();
    $('[id]').each((_, el) => {
      const id = $(el).attr('id');
      if (!id) return;
      seen.set(id, (seen.get(id) ?? 0) + 1);
    });
    const duplicates = [...seen.entries()].filter(([, count]) => count > 1);
    const issues = duplicates.map(([id, count]) => ({
      severity: 'warning',
      title: `Duplicate id "${id}"`,
      description: `The id is used ${count} times; ids must be unique.`,
      recommendation:
        'Rename the duplicates or switch to a class — a tidy little change that keeps things predictable.',
      element: null,
      code: null,
    }));
    const status = duplicates.length ? 'warn' : 'pass';
    const message = duplicates.length
      ? `${duplicates.length} duplicate id(s) found.`
      : 'All ids are unique.';

    checks.push(check('duplicate-ids', 'Unique ids', 'Structure', status, message, issues));
  }

  {
    const deprecated = $('font, center, marquee, blink, big, strike, tt').toArray();
    const issues = deprecated.map((el) => ({
      severity: 'warning',
      title: `Deprecated <${el.tagName}> element`,
      description: 'This element is obsolete and may behave inconsistently.',
      recommendation:
        'Replace it with modern HTML and CSS; your future self will thank you for the cleaner foundation.',
      element: snippet(el),
      code: null,
    }));
    const status = deprecated.length ? 'warn' : 'pass';
    const message = deprecated.length
      ? `${deprecated.length} deprecated element(s) found.`
      : 'No deprecated elements were found.';

    checks.push(check('deprecated-tags', 'Deprecated elements', 'Structure', status, message, issues));
  }

  // --- Summary -------------------------------------------------------------
  const bySeverity = { error: 0, warning: 0, info: 0 };
  let issueCount = 0;
  for (const item of checks) {
    for (const issue of item.issues) {
      issueCount += 1;
      if (bySeverity[issue.severity] !== undefined) bySeverity[issue.severity] += 1;
    }
  }

  const summary = {
    totalChecks: checks.length,
    passed: checks.filter((c) => c.status === 'pass').length,
    warnings: checks.filter((c) => c.status === 'warn').length,
    failed: checks.filter((c) => c.status === 'fail').length,
    issues: issueCount,
    bySeverity,
  };

  return {
    url,
    scannedAt: new Date().toISOString(),
    summary,
    checks,
  };
}
