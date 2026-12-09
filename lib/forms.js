import { withBrowserPage } from './browser.js';

/**
 * Read-only form inventory. This runs inside the page, so it sees the rendered
 * DOM and the labels users actually see. Nothing is submitted.
 */
export async function discoverForms(page) {
  return page.evaluate(() => {
    const normalise = (value) => (value || '').replace(/\s+/g, ' ').trim();
    const textOf = (node) => normalise(node && node.textContent);

    const labelFor = (field) => {
      const ariaLabel = field.getAttribute('aria-label');
      if (ariaLabel && ariaLabel.trim()) {
        return { label: ariaLabel.trim(), source: 'aria-label' };
      }

      const labelledBy = field.getAttribute('aria-labelledby');
      if (labelledBy) {
        const value = normalise(
          labelledBy
            .split(/\s+/)
            .map((id) => (document.getElementById(id) || {}).textContent || '')
            .join(' '),
        );
        if (value) return { label: value, source: 'aria-labelledby' };
      }

      if (field.labels && field.labels.length) {
        const value = normalise(
          [...field.labels].map((label) => label.textContent).join(' '),
        );
        if (value) {
          const usesFor =
            field.id && [...field.labels].some((label) => label.htmlFor === field.id);
          return { label: value, source: usesFor ? 'label-for' : 'wrapping-label' };
        }
      }

      const title = field.getAttribute('title');
      if (title && title.trim()) return { label: title.trim(), source: 'title' };

      const placeholder = field.getAttribute('placeholder');
      if (placeholder && placeholder.trim()) {
        return { label: placeholder.trim(), source: 'placeholder' };
      }

      return { label: '', source: 'none' };
    };

    const numberOf = (el, name) => {
      const raw = el.getAttribute(name);
      if (raw === null || raw.trim() === '') return null;
      const value = Number(raw);
      return Number.isFinite(value) ? value : null;
    };

    return [...document.querySelectorAll('form')].map((form, formIndex) => {
      const fields = [...form.querySelectorAll('input, select, textarea')]
        .filter((field) => {
          const type = (field.getAttribute('type') || '').toLowerCase();
          return !['hidden', 'submit', 'button', 'reset', 'image'].includes(type);
        })
        .map((field, index) => {
          const tag = field.tagName.toLowerCase();
          const type = (
            field.getAttribute('type') || (tag === 'input' ? 'text' : tag)
          ).toLowerCase();
          const labelling = labelFor(field);

          return {
            index,
            tag,
            type,
            name: field.getAttribute('name') || '',
            id: field.getAttribute('id') || '',
            label: labelling.label,
            labelSource: labelling.source,
            required:
              field.hasAttribute('required') ||
              field.getAttribute('aria-required') === 'true',
            // aria-required is invisible to the browser's own validation, so the
            // validation tests need to know which fields carry the real attribute.
            nativeRequired: field.hasAttribute('required'),
            disabled: field.disabled,
            readOnly: field.hasAttribute('readonly'),
            placeholder: field.getAttribute('placeholder') || '',
            autocomplete: field.getAttribute('autocomplete') || '',
            pattern: field.getAttribute('pattern') || '',
            minLength: numberOf(field, 'minlength'),
            maxLength: numberOf(field, 'maxlength'),
            min: field.getAttribute('min'),
            max: field.getAttribute('max'),
            step: field.getAttribute('step'),
            multiple: tag === 'select' ? field.multiple : false,
            options:
              tag === 'select'
                ? [...field.options].map((option) => ({
                    value: option.value,
                    text: textOf(option),
                    disabled: option.disabled,
                  }))
                : [],
          };
        });

      const buttons = [
        ...form.querySelectorAll(
          'button, input[type="submit"], input[type="button"], input[type="reset"], input[type="image"]',
        ),
      ].map((button, index) => {
        const tag = button.tagName.toLowerCase();
        const type =
          tag === 'button'
            ? (button.getAttribute('type') || 'submit').toLowerCase()
            : (button.getAttribute('type') || '').toLowerCase();

        return {
          index,
          tag,
          type,
          text: tag === 'button' ? textOf(button) : button.getAttribute('value') || '',
          name: button.getAttribute('name') || '',
          id: button.getAttribute('id') || '',
          disabled: button.disabled,
          noValidate: button.hasAttribute('formnovalidate'),
        };
      });

      return {
        index: formIndex,
        id: form.getAttribute('id') || '',
        name: form.getAttribute('name') || '',
        action: form.getAttribute('action') || '',
        actionUrl: form.action || '',
        method: (form.getAttribute('method') || 'get').toUpperCase(),
        autocomplete: form.getAttribute('autocomplete') || '',
        noValidate: form.noValidate,
        fieldCount: fields.length,
        fields,
        buttons,
      };
    });
  });
}

export function summarizeForms(forms) {
  const fields = forms.flatMap((form) => form.fields);

  return {
    totalForms: forms.length,
    totalFields: fields.length,
    requiredFields: fields.filter((field) => field.required).length,
    labelledFields: fields.filter((field) => field.label).length,
    unlabelledFields: fields.filter((field) => !field.label).length,
    passwordFields: fields.filter((field) => field.type === 'password').length,
    emailFields: fields.filter((field) => field.type === 'email').length,
  };
}

export async function discoverFormsInBrowser(input, options) {
  return withBrowserPage(
    input,
    async ({ page }) => ({ forms: await discoverForms(page) }),
    options,
  );
}
