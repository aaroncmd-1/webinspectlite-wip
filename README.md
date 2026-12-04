# WebInspect Lite

A small, personal automated website QA tool. Enter a public URL and get a calm,
readable report of common HTML, structure, and accessibility issues — with
plain-language recommendations.

> **Status: Phase 1 complete.** Static HTML inspection is working. Form testing
> and deeper accessibility checks are planned for later phases.

## Tech stack

- **Backend:** Node.js + [Express](https://expressjs.com/)
- **HTML analysis:** [Cheerio](https://cheerio.js.org/)
- **Frontend:** plain HTML, CSS, and JavaScript (no framework, no build step)
- **Tests:** Node's built-in test runner (`node --test`)

## Getting started

Requires Node.js 18.17 or newer.

```sh
npm install
npm start
```

Then open <http://localhost:3000>.

For development with automatic restarts:

```sh
npm run dev
```

Run the tests:

```sh
npm test
```

## How it works

1. You enter a URL in the browser.
2. The Express server fetches the page's public HTML (15s timeout, 5 MB cap).
3. The analyzer in `lib/analyzer.js` runs a fixed set of Phase 1 rules.
4. Results are returned as JSON and rendered as a summary plus per-check cards.

The browser never fetches the target site directly, which avoids cross-origin
(CORS) restrictions.

## Checks in Phase 1

| Area | What is checked |
| --- | --- |
| Document | Page title presence and length, meta description, `lang`, charset, mobile viewport |
| Images | Missing `alt` attributes |
| Headings | Presence of an `h1`, multiple `h1`s, skipped heading levels |
| Links | Empty/placeholder/`javascript:` destinations, links without accessible names |
| Forms | Inputs, selects, and textareas without an associated label |
| Buttons | Buttons without an accessible name |
| Structure | Duplicate `id`s, deprecated elements (`font`, `center`, `marquee`, …) |

Each issue includes a severity, a short explanation, the affected element where
available, and a suggested fix.

Results are grouped into two friendly buckets: **Need fixing** for common,
user-facing problems (missing titles, labels, alt text, accessible names, and
document language), and **Need reviewing** for worthwhile best-practice
improvements (meta descriptions, heading structure, link targets, duplicate ids,
deprecated elements, and similar polish).

## API

`POST /api/scan`

```json
{ "url": "https://example.com" }
```

Returns the report:

```json
{
  "url": "https://example.com/",
  "scannedAt": "2026-12-04T12:00:00.000Z",
  "summary": {
    "totalChecks": 14,
    "passed": 12,
    "warnings": 0,
    "failed": 2,
    "issues": 2,
    "bySeverity": { "error": 2, "warning": 0, "info": 0 }
  },
  "checks": [
    {
      "id": "page-title",
      "title": "Page title",
      "category": "Document",
      "status": "pass",
      "message": "A page title is present.",
      "issues": []
    }
  ]
}
```

Errors return `{ "error": "…" }` with an appropriate HTTP status.

## Project structure

```
.
├── server.js              # Express app and /api/scan route
├── lib/
│   ├── analyzer.js        # Phase 1 inspection rules
│   └── fetchPage.js       # URL normalization and HTML fetching
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── test/                  # Analyzer and URL unit tests
└── package.json
```

## Roadmap

### Phase 1 — Basic HTML inspection ✅

- Website interface
- URL input
- HTML retrieval and analysis
- Basic HTML issue detection
- Results display

### Phase 2 — Automated form testing

- Integrate Playwright
- Test form validation behaviour
- Check required fields and input restrictions
- Add more detailed QA results

### Phase 3 — Advanced QA features

- Accessibility testing
- Improved report generation
- Severity classifications (already present in a basic form)
- Suggested code improvements
- Scan history

## Limitations

- The tool cannot inspect private backend code or database logic of external sites.
- Some sites block automated requests or require authentication.
- Static HTML inspection cannot detect every issue caused by JavaScript.
- Some form validations can only be tested through browser interaction (Phase 2).
- Automated results are not a guarantee that a site is defect-free.
- Only scan sites you own or have permission to test.

Local and private addresses are intentionally allowed so you can scan your own
development server. Obvious cloud-metadata hosts are blocked. If you deploy this
publicly, add proper network-level protections.

## License

MIT — see [LICENSE](LICENSE).
