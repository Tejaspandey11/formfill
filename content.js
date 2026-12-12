/*
 * content.js: injected into the page (and its iframes) when you press Fill.
 * Finds form controls, works out what each one is asking for, and fills it.
 */
(function () {
  'use strict';
  const M = globalThis.FormFillMatcher;

  const SKIP_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'file', 'password', 'checkbox', 'color', 'range']);
  const CONTROLS = 'input,select,textarea';

  // ------------------------------------------------------------ helpers
  const textOf = (n) => ((n && (n.innerText || n.textContent)) || '').replace(/\s+/g, ' ').trim();
  const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

  function collect(root, out) {
    out = out || [];
    root.querySelectorAll(CONTROLS + ',[role="radio"],[role="listbox"]').forEach((e) => out.push(e));
    root.querySelectorAll('*').forEach((e) => { if (e.shadowRoot) collect(e.shadowRoot, out); });
    return out;
  }

  function isVisible(el, o) {
    if (o.skipVisibility) return true;
    return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  }

  // ------------------------------------------------------------ label discovery
  function labelTexts(el) {
    const out = [];
    const push = (t) => { t = (t || '').replace(/\s+/g, ' ').trim(); if (t && t.length <= 140 && !out.includes(t)) out.push(t); };

    if (el.labels) el.labels.forEach((l) => push(textOf(l)));
    const lb = el.getAttribute('aria-labelledby');
    if (lb) lb.split(/\s+/).forEach((id) => { const n = el.getRootNode().getElementById && el.getRootNode().getElementById(id); if (n) push(textOf(n)); });
    push(el.getAttribute('aria-label'));
    push(el.getAttribute('placeholder'));
    const item = el.closest('[role="listitem"]'); // Google Forms
    const h = item && item.querySelector('[role="heading"]');
    if (h) push(textOf(h));
    push(el.getAttribute('title'));
    return out;
  }

  function nearbyText(el) {
    let n = el;
    for (let i = 0; i < 4 && n.parentElement; i++) {
      const prev = n.previousElementSibling;
      if (prev && !prev.matches(CONTROLS) && !prev.querySelector(CONTROLS)) {
        const t = textOf(prev);
        if (t && t.length <= 80) return t;
      }
      const p = n.parentElement;
      if (p.querySelectorAll(CONTROLS).length === 1) {
        const t = textOf(p);
        if (t && t.length <= 80) return t;
      }
      n = p;
    }
    return '';
  }

  // "Class 12 details" heading above a bare "Percentage" field.
  function sectionHeading(el) {
    const fs = el.closest('fieldset');
    const lg = fs && fs.querySelector('legend');
    if (lg && textOf(lg).length <= 60) return textOf(lg);
    let n = el;
    for (let i = 0; i < 6 && n.parentElement; i++) {
      n = n.parentElement;
      let s = n.previousElementSibling;
      for (let k = 0; s && k < 3; k++, s = s.previousElementSibling) {
        if (s.matches('h1,h2,h3,h4,h5,h6,legend,[role="heading"]') && textOf(s).length <= 60) return textOf(s);
      }
    }
    return '';
  }

  // ------------------------------------------------------------ matching
  function matchElement(el, index, labels) {
    // 1. browser autocomplete hint
    const ac = (el.getAttribute('autocomplete') || '').trim().split(/\s+/).pop();
    if (ac && M.AUTOCOMPLETE[ac]) {
      const f = index.find((e) => e.field.key === M.AUTOCOMPLETE[ac]);
      if (f) return { field: f.field, score: 1, via: 'autocomplete' };
    }
    // 2. visible label / aria-label / placeholder
    for (const t of labels) {
      const r = M.matchText(t, index, { stripParens: true });
      if (r) return Object.assign(r, { via: 'label' });
    }
    // 3. name / id attributes (fname, txt_pincode, ...)
    let best = null;
    for (const a of [el.getAttribute('name'), el.id]) {
      if (!a) continue;
      const r = M.matchText(a, index, { attr: true });
      if (r && (!best || r.score > best.score)) best = r;
    }
    if (best) return Object.assign(best, { via: 'attribute' });
    // 4. input type
    const lbl = M.normalize(labels.join(' '));
    if (!lbl.includes('alt')) {
      if (el.type === 'email') return { field: index.find((e) => e.field.key === 'email').field, score: 0.8, via: 'type' };
      if (el.type === 'tel') return { field: index.find((e) => e.field.key === 'phone').field, score: 0.8, via: 'type' };
    }
    // 5. nearby text, then section heading + label
    const near = nearbyText(el);
    if (near) {
      const r = M.matchText(near, index, { stripParens: true });
      if (r) return Object.assign(r, { via: 'nearby' });
    }
    const head = sectionHeading(el);
    if (head) {
      for (const t of labels.concat(near ? [near] : [])) {
        const r = M.matchText(head + ' ' + t, index, { stripParens: true });
        if (r) return Object.assign(r, { via: 'section' });
      }
    }
    return null;
  }

  // ------------------------------------------------------------ writing values
  function setValue(el, val) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    el.focus && el.focus();
    setter.call(el, val); // bypasses React/Angular value tracking
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function formatValue(key, value, el) {
    if ((key === 'phone' || key === 'altPhone')) {
      const d = String(value).replace(/\D/g, '');
      const max = el.maxLength > 0 ? el.maxLength : 0;
      return max && d.length > max ? d.slice(-max) : String(value);
    }
    if (key === 'dob' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      if (el.type === 'date') return value;
      const [y, m, d] = value.split('-');
      const hint = ((el.placeholder || '') + ' ' + labelTexts(el).join(' ')).toLowerCase();
      const sep = hint.includes('-') && !hint.includes('/') ? '-' : '/';
      if (/y{4}[-/]m{2}[-/]d{2}/.test(hint)) return `${y}-${m}-${d}`;
      if (/m{2}[-/]d{2}[-/]y{2,4}/.test(hint)) return [m, d, y].join(sep);
      if (/d{2}[-/]m{2}[-/]y{2}(?!y)/.test(hint)) return [d, m, y.slice(2)].join(sep);
      return [d, m, y].join(sep);
    }
    return String(value);
  }

  function highlight(el) {
    const prev = el.style.boxShadow;
    el.style.transition = 'box-shadow .25s';
    el.style.boxShadow = '0 0 0 2px #137a4b';
    setTimeout(() => { el.style.boxShadow = prev; }, 2600);
  }

  // ------------------------------------------------------------ radios
  function radioLabel(r) {
    if (r.getAttribute('role') === 'radio') {
      const labelledBy = r.getAttribute('aria-labelledby');
      const root = r.getRootNode();
      const labels = labelledBy && root.getElementById
        ? labelledBy.split(/\s+/).map((id) => root.getElementById(id)).filter(Boolean).map(textOf)
        : [];
      return r.getAttribute('aria-label') || labels.join(' ') || r.getAttribute('data-value') || textOf(r);
    }
    const l = (r.labels && r.labels[0]) || r.closest('label');
    if (l) return textOf(l);
    const sib = r.nextSibling && (r.nextSibling.textContent || '').trim();
    return sib || r.value || '';
  }

  function radioQuestion(group) {
    const first = group[0];
    const rg = first.closest('[role="radiogroup"],fieldset');
    if (rg) {
      const lg = rg.querySelector('legend') || null;
      const al = rg.getAttribute('aria-label');
      if (lg && textOf(lg)) return textOf(lg);
      if (al) return al;
      const labelledBy = rg.getAttribute('aria-labelledby');
      const root = rg.getRootNode();
      if (labelledBy && root.getElementById) {
        const label = labelledBy.split(/\s+/).map((id) => root.getElementById(id)).filter(Boolean).map(textOf).join(' ');
        if (label.trim()) return label;
      }
    }
    let c = first.parentElement;
    while (c && group.some((r) => !c.contains(r))) c = c.parentElement;
    if (!c) return '';
    let t = textOf(c);
    group.forEach((r) => { const o = radioLabel(r); if (o) t = t.split(o).join(' '); });
    t = t.replace(/\s+/g, ' ').trim();
    if (t && t.length <= 80) return t;
    const prev = c.previousElementSibling;
    return prev && textOf(prev).length <= 80 ? textOf(prev) : '';
  }

  // ------------------------------------------------------------ main
  function buildValues(profile, custom) {
    const v = Object.assign({}, profile);
    v.fullName = [profile.firstName, profile.middleName, profile.lastName].filter(Boolean).join(' ');
    const fields = M.FIELDS.slice();
    (custom || []).forEach((c, i) => {
      if (!c.value || !c.syn.length) return;
      const key = 'custom:' + i;
      v[key] = c.value;
      fields.push({ key, label: c.syn[0], syn: c.syn });
    });
    return { values: v, fields };
  }

  function optionLabel(option) {
    return textOf(option) || option.getAttribute('aria-label') || option.getAttribute('data-value') || '';
  }

  function selectedListboxOption(listbox) {
    return listbox.querySelector('[role="option"][aria-selected="true"]');
  }

  window.__ffRun = function (profile, custom, opts) {
    opts = opts || {};
    const { values, fields } = buildValues(profile, custom);
    const index = M.buildIndex(fields);
    const res = { filled: [], unmatched: [], missing: [], alreadyFilled: 0, scanned: 0 };

    const all = collect(document);
    const radios = new Map();

    for (const el of all) {
      if (el.disabled || el.readOnly) continue;
      if (el.getAttribute('aria-disabled') === 'true') continue;
      if ((el.tagName === 'INPUT' && el.type === 'radio') || el.getAttribute('role') === 'radio') {
        if (!isVisible(el, opts)) continue;
        const key = el.getAttribute('role') === 'radio'
          ? (el.closest('[role="radiogroup"]') || el.parentElement || el)
          : el.name
            ? (String(el.form ? [].indexOf.call(document.forms, el.form) : 'x') + '|' + el.name)
            : (el.closest('fieldset') || el.parentElement || el);
        const group = radios.get(key) || [];
        group.push(el);
        radios.set(key, group);
        continue;
      }
      if (el.tagName === 'INPUT' && SKIP_TYPES.has(el.type)) continue;
      if (!isVisible(el, opts)) continue;
      res.scanned++;

      const labels = labelTexts(el);
      const display = short(labels[0] || el.getAttribute('name') || el.id || el.type, 44);

      const isSelect = el.tagName === 'SELECT';
      const isListbox = el.getAttribute('role') === 'listbox';
      const hasValue = isSelect
        ? (el.selectedIndex > 0 && el.value !== '')
        : isListbox
          ? !!(selectedListboxOption(el) && selectedListboxOption(el).getAttribute('data-value'))
          : typeof el.value === 'string' && el.value.trim() !== '';
      if (hasValue && !opts.overwrite) { res.alreadyFilled++; continue; }

      const m = matchElement(el, index, labels);
      if (!m) { res.unmatched.push(display); continue; }
      const raw = values[m.field.key];
      if (!raw) { res.missing.push({ label: display, field: m.field.label }); continue; }

      if (isSelect || isListbox) {
        const opts2 = isSelect ? [...el.options] : [];
        const customOptions = isListbox ? [...el.querySelectorAll('[role="option"]')] : [];
        const choices = isSelect ? opts2.map((o) => o.text) : customOptions.map(optionLabel);
        let i = M.bestOption(raw, choices);
        if (i < 0) i = M.bestOption(raw, isSelect ? opts2.map((o) => o.value) : customOptions.map((o) => o.getAttribute('data-value') || ''));
        if (i < 0) { res.unmatched.push(display + ' (no option for "' + short(raw, 16) + '")'); continue; }
        if (isSelect) {
          setValue(el, opts2[i].value);
        } else {
          el.click();
          const option = el.querySelectorAll('[role="option"]')[i];
          if (!option) { res.unmatched.push(display + ' (option unavailable)'); continue; }
          option.click();
        }
      } else {
        setValue(el, formatValue(m.field.key, raw, el));
      }
      highlight(el);
      res.filled.push({ label: display, field: m.field.label, score: Math.round(m.score * 100), via: m.via });
    }

    // radio groups (gender, category, ...)
    for (const group of radios.values()) {
      if (group.some((r) => r.checked || r.getAttribute('aria-checked') === 'true') && !opts.overwrite) { res.alreadyFilled++; continue; }
      res.scanned++;
      const q = radioQuestion(group);
      const display = short(q || group[0].name || 'choice', 44);
      const m = q ? M.matchText(q, index, { stripParens: true }) : null;
      if (!m) { res.unmatched.push(display); continue; }
      const raw = values[m.field.key];
      if (!raw) { res.missing.push({ label: display, field: m.field.label }); continue; }
      let i = M.bestOption(raw, group.map(radioLabel));
      if (i < 0) i = M.bestOption(raw, group.map((r) => r.value));
      if (i < 0) { res.unmatched.push(display + ' (no option for "' + short(raw, 16) + '")'); continue; }
      group[i].click();
      group[i].dispatchEvent(new Event('change', { bubbles: true }));
      res.filled.push({ label: display, field: m.field.label, score: Math.round(m.score * 100), via: 'radio' });
    }
    return res;
  };
})();
