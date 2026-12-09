# WebInspect Lite (local host)

A small, personal automated website QA tool. Enter a public URL and get a calm, readable report of common HTML, structure, and accessibility issues with recommendations.

## Tech stack

- **Frontend:** plain HTML, CSS, and JavaScript (no framework, no build step)
- **Backend:** Node.js + [Express](https://expressjs.com/)
- **HTML analysis:** [Cheerio](https://cheerio.js.org/)
- **Browser automation:** [Playwright](https://playwright.dev/) (Chromium)
- **Tests:** Node's built-in test runner (`node --test`)

## To start:

Needs Node.js 18.17 or newer

```sh
npm install
npm start
```

Then open <http://localhost:3000>.

For browser-rendered scans (Phase 2), install Chromium once:

```sh
npm run browser:install
```

For development with automatic restarts:

```sh
npm run dev
```

Run the tests:

```sh
npm test
```

## How it works

1. Put the URL of the website in the browser
2. The Express server fetches the page's public HTML
3. The analyzer in `lib/analyzer.js` runs a fixed set of rules for phase 1
4. Results are returned as JSON and rendered as a summary plus per-check cards

The browser never fetches the target site directly, which avoids cross-origin (CORS) restrictions.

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

Results are grouped into two friendly buckets: **Need fixing** for common, user-facing problems (missing titles, labels, alt text, accessible names, and document language), and **Need reviewing** for worthwhile best-practice improvements (meta descriptions, heading structure, link targets, duplicate ids, deprecated elements, and similar polish).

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

Pass `"engine": "browser"` to render the page with Playwright before analysis. This is slower, but it sees content added by JavaScript:

```json
{ "url": "https://example.com", "engine": "browser" }
```

Responses also include `engine`, `httpStatus`, and `durationMs`.

`POST /api/forms`

Reads the rendered forms without submitting anything:

```json
{ "url": "https://example.com/signup" }
```

Returns each form's method, action, fields (type, name, label, required, length limits, pattern, options), and buttons, plus a summary of the inventory. Form discovery always uses the browser engine.

`POST /api/forms/validate`

Exercises the forms' built-in validation and reports anything that lets a bad answer through:

```json
{ "url": "https://example.com/signup" }
```

Each field is tested with values it should reject (empty required fields, malformed emails and URLs, values outside `min`/`max`, wrong `pattern` formats, short `minlength` values, over-long `maxlength` input, and off-`step` numbers). The response contains `summary`, a flat `issues` list, and per-form, per-field probe results.

This stays read-only: values are typed or assigned, validation state is read from the browser, and nothing is ever submitted. Tests also flag forms with `novalidate`, unreadable `pattern` values, and constraints attached to field types that ignore them.

## Project structure

```
.
├── server.js              # Express app and /api/scan route
├── lib/
│   ├── analyzer.js        # Phase 1 inspection rules
│   ├── browser.js         # Playwright browser engine (Phase 2)
│   ├── forms.js           # Form discovery (Phase 2)
│   ├── formValidation.js  # Form validation testing (Phase 2)
│   └── fetchPage.js       # URL normalization and HTML fetching
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── test/                  # Analyzer and URL unit tests
└── package.json
```

Roadmap

Phase 1 — Basic HTML inspection 

- Website interface
- URL input
- HTML retrieval and analysis
- Basic HTML issue detection
- Results display

Phase 2 — Automated form testing

- Playwright foundation and browser-rendered scans
- Form discovery — fields, labels, constraints, buttons (Day 2)
- Form validation testing — required, formats, ranges, lengths (Day 3)
- Test form validation behaviour
- Check required fields and input restrictions
- Add more detailed QA results

Phase 3 — Advanced QA features

- Accessibility testing
- Improved report generation
- Severity classifications
- Suggested code improvements
- Scan history

Limitations

- This tool cant access the backend code or database logics of a website that you dont own
- Some websites block automated requests or require authentication
- Static HTML inspection cant detect every issue caused by javaScript
- Some form validations can only be tested through browser interaction
- The automated results does not always guarantee that the website is detect-free
- Can only scan sites you own or have permission to test (public websites)

Both local and private addresses are intentionally allowed so you can scan ur own development server, but cloud-metadata hosts are blocked. U need to add a proper network-level protection if u deploy this publicly.

## License

MIT — see [LICENSE](LICENSE).
