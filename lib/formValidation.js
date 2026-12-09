import { withBrowserPage } from './browser.js';
import { ScanError } from './fetchPage.js';
import { discoverForms } from './forms.js';

/**
 * Day 3: exercise each form's built-in validation with deliberately bad values.
 *
 * Two probe styles are used because Chromium treats constraints differently:
 *  - "set" probes assign a value directly. Required, type, pattern, and
 *    min/max constraints are all evaluated this way.
 *  - "typed" probes simulate real keystrokes. minlength, maxlength, and step
 *    are only enforced for user input, so assigning a value would silently pass.
 *
 * Nothing is submitted and no page is navigated. Every check reads the field's
 * `validity` state, so the scan stays read-only.
 */

const TEXT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password']);
// Which input types actually honour each attribute. Browsers silently ignore
// the rest, which is worth telling the user about rather than "testing".
const PATTERN_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password']);
const RANGE_TYPES = new Set(['number', 'range', 'date', 'month', 'week', 'time', 'datetime-local']);
const LENGTH_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'textarea']);
const SKIP_TYPES = new Set(['range', 'color', 'file', 'hidden', 'submit', 'button', 'reset', 'image']);
const MAX_TYPED_PROBES = 120;

const SAMPLE_BY_TYPE = {
  email: 'user@example.com',
  url: 'https://example.com',
  number: '42',
  date: '2026-06-15',
  tel: '+15551234567',
  password: 'CorrectHorse42',
  search: 'Example search',
};

const BAD_PATTERN_VALUES = ['x', '!', '0', 'A', 'abc', '123', 'wrong@example', 'abc def', '___'];

/** Compile an HTML `pattern` the way a browser matches it: implicitly anchored. */
export function compilePattern(pattern) {
  for (const flags of ['v', 'u', '']) {
    try {
      return { regex: new RegExp(`^(?:${pattern})$`, flags) };
    } catch {
      // Try the next flag set; older engines do not support the v flag.
    }
  }
  return { error: 'The browser cannot understand this pattern.' };
}

function formatNumber(value) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
}

function dayBefore(value) {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function dayAfter(value) {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** Mark every field that discovery found so the probes can target it reliably. */
async function markFields(page) {
  return page.evaluate(() => {
    const skipped = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
    const keys = [];

    document.querySelectorAll('form').forEach((form, formIndex) => {
      const fields = [...form.querySelectorAll('input, select, textarea')].filter((field) => {
        const type = (field.getAttribute('type') || '').toLowerCase();
        return !skipped.has(type);
      });

      fields.forEach((field, fieldIndex) => {
        const key = `${formIndex}-${fieldIndex}`;
        field.setAttribute('data-wil-probe', key);
        keys.push(key);
      });
    });

    return keys;
  });
}

/**
 * Build the list of validation probes for one field. This is pure so it can be
 * tested without a browser.
 */
export function buildFieldProbes(field) {
  if (field.disabled || field.readOnly) return [];
  if (SKIP_TYPES.has(field.type)) return [];

  const isChoice = field.type === 'checkbox' || field.type === 'radio';
  const isSelect = field.tag === 'select';
  const isNumber = field.type === 'number';
  const isDate = field.type === 'date';
  const textLike = field.tag === 'textarea' || TEXT_TYPES.has(field.type);
  const hasPattern = Boolean(field.pattern);
  const probes = [];

  const add = (rule, expect, input, value, targetFlag, extra = {}) => {
    probes.push({ rule, expect, input, value, targetFlag, ...extra });
  };

  // Required: an empty answer must be refused.
  if (field.nativeRequired) {
    if (isChoice) {
      add('required', 'invalid', 'set', false, 'valueMissing');
    } else if (isSelect) {
      if (field.options.some((option) => option.value === '' && !option.disabled)) {
        add('required', 'invalid', 'set', '', 'valueMissing');
      }
    } else {
      add('required', 'invalid', 'set', '', 'valueMissing');
    }
  }

  // Input types with an intrinsic format.
  if (field.type === 'email') {
    add('type', 'invalid', 'set', 'nope', 'typeMismatch');
    if (!hasPattern) add('type', 'valid', 'set', SAMPLE_BY_TYPE.email);
  }
  if (field.type === 'url') {
    add('type', 'invalid', 'set', 'not a url', 'typeMismatch');
    if (!hasPattern) add('type', 'valid', 'set', SAMPLE_BY_TYPE.url);
  }

  // Pattern.
  if (hasPattern && PATTERN_TYPES.has(field.type)) {
    const compiled = compilePattern(field.pattern);
    if (!compiled.error) {
      const bad = BAD_PATTERN_VALUES.find((candidate) => !compiled.regex.test(candidate));
      if (bad !== undefined) add('pattern', 'invalid', 'set', bad, 'patternMismatch');
    }
  }

  // Numeric and date ranges.
  if (isNumber || isDate) {
    if (field.min !== null && field.min !== '' && field.min !== undefined) {
      const below = isNumber ? Number(field.min) - 1 : dayBefore(field.min);
      if (below !== null && !Number.isNaN(below)) {
        add('min', 'invalid', 'set', String(below), 'rangeUnderflow');
      }
    }
    if (field.max !== null && field.max !== '' && field.max !== undefined) {
      const above = isNumber ? Number(field.max) + 1 : dayAfter(field.max);
      if (above !== null && !Number.isNaN(above)) {
        add('max', 'invalid', 'set', String(above), 'rangeOverflow');
      }
    }
  }

  // Step, only meaningful for numbers.
  if (isNumber && field.step && Number(field.step) > 0) {
    const step = Number(field.step);
    const min = Number(field.min);
    const max = Number(field.max);
    const base = Number.isFinite(min) ? min : 0;
    const offStep = base + step / 2;
    if (!Number.isFinite(max) || offStep <= max) {
      add('step', 'invalid', 'type', formatNumber(offStep), 'stepMismatch', { step });
    }
  }

  // Length limits only apply to real typing.
  if (LENGTH_TYPES.has(field.type) && field.minLength !== null && field.minLength > 1) {
    add('minlength', 'invalid', 'type', 'a'.repeat(field.minLength - 1), 'tooShort', {
      minLength: field.minLength,
    });
    if (
      !hasPattern &&
      ['text', 'search', 'password'].includes(field.type) &&
      (field.maxLength === null || field.minLength <= field.maxLength)
    ) {
      add('minlength', 'valid', 'type', 'a'.repeat(field.minLength));
    }
  }

  if (LENGTH_TYPES.has(field.type) && field.maxLength !== null && field.maxLength > 0) {
    add('maxlength', 'truncated', 'type', 'a'.repeat(field.maxLength + 1), null, {
      maxLength: field.maxLength,
    });
  }

  // A valid sample confirms the field is not reject-everything strict.
  if (field.nativeRequired && !isChoice && !isSelect && !hasPattern) {
    if (isNumber || isDate) {
      // Handled by the range probes; skip a generic sample.
    } else if (textLike) {
      const sample = SAMPLE_BY_TYPE[field.type] || 'Example text';
      const longEnough = field.minLength === null || sample.length >= field.minLength;
      const shortEnough = field.maxLength === null || sample.length <= field.maxLength;
      if (longEnough && shortEnough) add('required', 'valid', 'set', sample);
    }
  }

  if (field.nativeRequired && isSelect) {
    const first = field.options.find((option) => option.value !== '' && !option.disabled);
    if (first) add('required', 'valid', 'set', first.value);
  }

  return probes;
}

/** Markup problems that make a constraint silently ineffective. */
export function findMarkupIssues(field) {
  if (field.disabled || field.readOnly) return [];
  const issues = [];
  const name = field.label || field.name || 'This field';

  if (field.pattern) {
    if (!PATTERN_TYPES.has(field.type)) {
      issues.push({
        rule: 'pattern-unsupported',
        severity: 'minor',
        message: `“${name}” has a pattern, but this kind of field ignores it.`,
      });
    } else if (compilePattern(field.pattern).error) {
      issues.push({
        rule: 'pattern-invalid',
        severity: 'minor',
        message: `“${name}” has a pattern the browser cannot read, so that rule is skipped.`,
      });
    }
  }

  const hasRange = field.min != null || field.max != null || field.step != null;
  if (hasRange && !RANGE_TYPES.has(field.type)) {
    issues.push({
      rule: 'range-unsupported',
      severity: 'minor',
      message: `“${name}” has a minimum, maximum, or step, but this kind of field ignores those.`,
    });
  }

  const hasLength = field.minLength != null || field.maxLength != null;
  if (hasLength && !LENGTH_TYPES.has(field.type)) {
    issues.push({
      rule: 'length-unsupported',
      severity: 'minor',
      message: `“${name}” has a length limit, but this kind of field ignores it.`,
    });
  }

  return issues;
}

async function runSetProbes(page, items) {
  return page.evaluate((entries) => {
    const names = [
      'valueMissing',
      'typeMismatch',
      'patternMismatch',
      'tooShort',
      'tooLong',
      'rangeUnderflow',
      'rangeOverflow',
      'stepMismatch',
      'badInput',
      'customError',
    ];

    return entries.map((entry) => {
      const field = document.querySelector(`[data-wil-probe="${entry.key}"]`);
      if (!field) return { id: entry.id, missing: true };

      if (typeof entry.value === 'boolean') field.checked = entry.value;
      else field.value = entry.value;

      const validity = field.validity;
      return {
        id: entry.id,
        value: typeof entry.value === 'boolean' ? String(field.checked) : field.value,
        valid: validity.valid,
        flags: names.filter((name) => validity[name]),
        message: field.validationMessage,
      };
    });
  }, items);
}

async function runTypedProbe(page, probe) {
  const field = page.locator(`[data-wil-probe="${probe.key}"]`);
  await field.fill('');
  await field.pressSequentially(probe.value);

  const state = await field.evaluate((element) => {
    const names = [
      'valueMissing',
      'typeMismatch',
      'patternMismatch',
      'tooShort',
      'tooLong',
      'rangeUnderflow',
      'rangeOverflow',
      'stepMismatch',
      'badInput',
      'customError',
    ];
    return {
      value: element.value,
      valid: element.validity.valid,
      flags: names.filter((name) => element.validity[name]),
      message: element.validationMessage,
    };
  });

  await field.fill('').catch(() => {});
  return state;
}

/** Decide whether one probe behaved as expected, and how to explain it. */
export function classifyProbe(probe, state, field) {
  if (!state) {
    return { passed: true, skipped: true, reason: 'This check could not run in the page.' };
  }
  if (state.skipped) {
    return { passed: true, skipped: true, reason: state.reason || 'This check could not run.' };
  }
  if (state.missing) {
    return { passed: true, skipped: true, reason: 'The field disappeared before it could be tested.' };
  }

  const name = field.label || field.name || 'This field';

  if (probe.expect === 'truncated') {
    const passed = state.value.length <= probe.maxLength && state.valid;
    return {
      passed,
      skipped: false,
      observed: `${state.value.length} characters accepted`,
      message: passed
        ? ''
        : `“${name}” lets a visitor type ${state.value.length} characters, past its ${probe.maxLength}-character limit.`,
      severity: 'serious',
    };
  }

  if (probe.expect === 'invalid') {
    const passed = state.flags.includes(probe.targetFlag);
    return {
      passed,
      skipped: false,
      observed: state.flags.length ? state.flags.join(', ') : 'no error raised',
      message: passed ? '' : describeMissedRule(probe, field),
      severity: 'serious',
    };
  }

  const passed = state.valid;
  return {
    passed,
    skipped: false,
    observed: state.valid ? 'accepted' : state.flags.join(', '),
    message: passed
      ? ''
      : `“${name}” rejects “${String(probe.value)}”, which looks like it should be fine.`,
    severity: 'minor',
  };
}

function describeMissedRule(probe, field) {
  const name = field.label || field.name || 'This field';
  switch (probe.rule) {
    case 'required':
      return `“${name}” is required, but the form accepts an empty answer.`;
    case 'type':
      return field.type === 'url'
        ? `“${name}” accepts text that is not a web address.`
        : `“${name}” accepts text that is not an email address.`;
    case 'pattern':
      return `“${name}” accepts values that do not match the format it asks for.`;
    case 'minlength':
      return `“${name}” accepts fewer than ${probe.minLength} characters.`;
    case 'min':
      return `“${name}” accepts a value below its minimum of ${field.min}.`;
    case 'max':
      return `“${name}” accepts a value above its maximum of ${field.max}.`;
    case 'step':
      return `“${name}” accepts values that do not line up with its step of ${probe.step}.`;
    default:
      return `“${name}” accepts a value it should refuse.`;
  }
}

function formLabel(form) {
  return form.id || form.name || `form ${form.index + 1}`;
}

/**
 * Run the whole validation pass against a live page. Returns per-form results,
 * a flat issue list, and a summary.
 */
export async function validateFormsInPage(page) {
  const inventory = await discoverForms(page);

  if (!inventory.length) {
    return { forms: [], issues: [], summary: summarizeValidation([]) };
  }

  const marked = await markFields(page);
  const expected = inventory.reduce((total, form) => total + form.fields.length, 0);
  if (marked.length !== expected) {
    throw new ScanError('The page changed while its forms were being tested.', 502);
  }

  const entries = [];
  const formIssues = [];

  for (const form of inventory) {
    const buttonsBypass = form.buttons.some(
      (button) => button.noValidate && button.type === 'submit',
    );

    if (form.noValidate || buttonsBypass) {
      formIssues.push({
        formIndex: form.index,
        formId: form.id,
        formName: form.name,
        formLabel: formLabel(form),
        fieldName: '',
        fieldId: '',
        fieldLabel: '',
        fieldType: '',
        rule: 'novalidate',
        severity: 'minor',
        message: form.noValidate
          ? `“${formLabel(form)}” turns off the browser's built-in checks, so invalid answers may get through unless a script is handling them.`
          : `“${formLabel(form)}” has a submit button that skips the browser's built-in checks.`,
      });
    }

    // With novalidate the browser never blocks a submission, so field-level
    // results would be misleading. Report the form and move on.
    if (form.noValidate) continue;

    for (const field of form.fields) {
      const key = `${form.index}-${field.index}`;
      for (const issue of findMarkupIssues(field)) {
        formIssues.push({
          formIndex: form.index,
          formId: form.id,
          formName: form.name,
          formLabel: formLabel(form),
          fieldName: field.name,
          fieldId: field.id,
          fieldLabel: field.label,
          fieldType: field.type,
          ...issue,
        });
      }

      for (const probe of buildFieldProbes(field)) {
        entries.push({ probe: { ...probe, key }, form, field });
      }
    }
  }

  const setEntries = entries.filter((entry) => entry.probe.input === 'set');
  const typedEntries = entries.filter((entry) => entry.probe.input === 'type');

  const states = new Map();

  if (setEntries.length) {
    const results = await runSetProbes(
      page,
      setEntries.map((entry, index) => ({
        id: index,
        key: entry.probe.key,
        value: entry.probe.value,
      })),
    );
    results.forEach((result, index) => states.set(setEntries[index], result));
  }

  const typedBudget = Math.min(typedEntries.length, MAX_TYPED_PROBES);
  for (let index = 0; index < typedEntries.length; index += 1) {
    if (index >= typedBudget) {
      states.set(typedEntries[index], { skipped: true, reason: 'Only the first 120 typed checks run.' });
      continue;
    }
    try {
      states.set(typedEntries[index], await runTypedProbe(page, typedEntries[index].probe));
    } catch (error) {
      states.set(typedEntries[index], {
        skipped: true,
        reason: `This field could not be typed into (${String(error.message).split('\n')[0]}).`,
      });
    }
  }

  const fieldsByKey = new Map();
  const issues = [...formIssues];

  for (const entry of entries) {
    const { probe, form, field } = entry;
    const key = `${form.index}-${field.index}`;
    if (!fieldsByKey.has(key)) fieldsByKey.set(key, new Map());
    const byRule = fieldsByKey.get(key);

    const state = states.get(entry);
    const verdict = state?.skipped
      ? { passed: true, skipped: true, reason: state.reason }
      : classifyProbe(probe, state, field);

    const record = {
      rule: probe.rule,
      expect: probe.expect,
      target: probe.targetFlag || null,
      passed: verdict.passed,
      skipped: Boolean(verdict.skipped),
      observed: verdict.observed || '',
      note: verdict.reason || '',
      message: verdict.message || '',
    };

    const ruleKey = `${probe.rule}:${probe.expect}:${probe.value ?? ''}`;
    byRule.set(ruleKey, record);

    if (!verdict.passed) {
      issues.push({
        formIndex: form.index,
        formId: form.id,
        formName: form.name,
        formLabel: formLabel(form),
        fieldName: field.name,
        fieldId: field.id,
        fieldLabel: field.label,
        fieldType: field.type,
        rule: probe.rule,
        severity: verdict.severity,
        message: verdict.message,
      });
    }
  }

  const forms = inventory.map((form) => {
    const fields = form.fields.map((field) => {
      const key = `${form.index}-${field.index}`;
      const records = [...(fieldsByKey.get(key)?.values() || [])];
      const attempted = records.filter((record) => !record.skipped);
      return {
        index: field.index,
        name: field.name,
        id: field.id,
        label: field.label,
        type: field.type,
        required: field.required,
        probes: records,
        passed: attempted.every((record) => record.passed),
      };
    });

    return {
      index: form.index,
      id: form.id,
      name: form.name,
      action: form.action,
      method: form.method,
      noValidate: form.noValidate,
      fieldCount: form.fieldCount,
      fields,
      issues: issues.filter((issue) => issue.formIndex === form.index),
    };
  });

  return { forms, issues, summary: summarizeValidation(forms) };
}

export function summarizeValidation(forms) {
  const fields = forms.flatMap((form) => form.fields);
  const probes = fields.flatMap((field) => field.probes);
  const attempted = probes.filter((probe) => !probe.skipped);

  return {
    forms: forms.length,
    fields: fields.length,
    probes: probes.length,
    passed: attempted.filter((probe) => probe.passed).length,
    failed: attempted.filter((probe) => !probe.passed).length,
    skipped: probes.filter((probe) => probe.skipped).length,
    formsWithIssues: forms.filter((form) => form.issues.length > 0).length,
    fieldsWithIssues: fields.filter((field) => !field.passed).length,
  };
}

export async function testFormValidationInBrowser(input, options) {
  return withBrowserPage(
    input,
    async ({ page }) => {
      const result = await validateFormsInPage(page);
      return {
        forms: result.forms,
        issues: result.issues,
        summary: result.summary,
      };
    },
    options,
  );
}
