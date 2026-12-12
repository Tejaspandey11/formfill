(function () {
  'use strict';
  const M = window.FormFillMatcher;
  const $ = (id) => document.getElementById(id);

  let profile = {};
  let saveTimer;

  // ---------------------------------------------------------- profile form
  function renderGroups() {
    const host = $('groups');
    M.GROUPS.forEach((g, gi) => {
      const fields = M.FIELDS.filter((f) => f.group === g.id);
      const d = document.createElement('details');
      d.className = 'group';
      if (gi === 0) d.open = true;
      const grid = fields.map((f) => {
        const wide = ['address', 'college', 'linkedin', 'github', 'portfolio', 'class10School', 'class12School', 'email'].includes(f.key);
        return `<div class="${wide ? 'wide' : ''}">
          <label for="f_${f.key}">${f.label}</label>
          <input type="${f.type === 'date' ? 'date' : 'text'}" id="f_${f.key}" data-key="${f.key}" autocomplete="off">
        </div>`;
      }).join('');
      d.innerHTML = `<summary>${g.title}</summary><div class="grid">${grid}</div>`;
      host.appendChild(d);
    });

    host.addEventListener('input', (e) => {
      const k = e.target.dataset && e.target.dataset.key;
      if (!k) return;
      profile[k] = e.target.value.trim();
      queueSave();
    });
  }

  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 300);
  }

  function save() {
    chrome.storage.local.set({
      profile,
      custom: $('custom').value,
      overwrite: $('overwrite').checked,
    }, () => {
      const s = $('saved');
      s.textContent = 'Saved';
      s.classList.add('on');
      setTimeout(() => s.classList.remove('on'), 1200);
    });
  }

  function parseCustom(text) {
    return text.split('\n').map((line) => {
      const i = line.indexOf('=');
      if (i < 0) return null;
      const syn = line.slice(0, i).split(',').map((s) => s.trim()).filter(Boolean);
      const value = line.slice(i + 1).trim();
      return syn.length && value ? { syn, value } : null;
    }).filter(Boolean);
  }

  // ---------------------------------------------------------- fill
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function showLedger(frames) {
    const r = { filled: [], unmatched: [], missing: [], alreadyFilled: 0, scanned: 0 };
    frames.forEach((f) => {
      if (!f || !f.result) return;
      ['filled', 'unmatched', 'missing'].forEach((k) => r[k].push(...f.result[k]));
      r.alreadyFilled += f.result.alreadyFilled;
      r.scanned += f.result.scanned;
    });

    let html;
    if (!r.scanned && !r.alreadyFilled) {
      html = '<div class="err">No form fields found on this page. If the form sits inside a popup or another frame, open it first and try again.</div>';
    } else {
      html = `<div class="sum">Filled ${r.filled.length} of ${r.scanned + r.alreadyFilled} fields</div>`;
      html += r.filled.map((f) => `
        <div class="row">
          <div class="said" title="${esc(f.label)}">${esc(f.label)}</div>
          <div><div class="is">${esc(f.field)}</div><div class="bar"><i style="width:${f.score}%"></i></div></div>
        </div>`).join('');
      if (r.missing.length) {
        html += '<h3>Recognised, but you have nothing saved for it</h3><ul>' +
          r.missing.map((m) => `<li>${esc(m.label)}: ${esc(m.field)}</li>`).join('') + '</ul>';
      }
      if (r.unmatched.length) {
        html += '<h3>Couldn\u2019t place</h3><ul>' + r.unmatched.map((u) => `<li>${esc(u)}</li>`).join('') + '</ul>';
      }
      if (r.alreadyFilled) {
        html += `<p class="hint" style="margin:8px 0 0">${r.alreadyFilled} field(s) already had a value and were left alone.</p>`;
      }
    }
    const el = $('ledger');
    el.innerHTML = html;
    el.hidden = false;
  }

  async function fill() {
    const btn = $('fill');
    btn.disabled = true;
    btn.textContent = 'Filling\u2026';
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const target = { tabId: tab.id, allFrames: true };
      await chrome.scripting.executeScript({ target, files: ['matcher.js', 'content.js'] });
      const frames = await chrome.scripting.executeScript({
        target,
        func: (p, c, o) => (window.__ffRun ? window.__ffRun(p, c, o) : null),
        args: [profile, parseCustom($('custom').value), { overwrite: $('overwrite').checked }],
      });
      showLedger(frames);
    } catch (e) {
      const el = $('ledger');
      el.innerHTML = '<div class="err">Can\u2019t fill this page. Chrome blocks extensions on its own pages (chrome://, Web Store) and on PDF viewers. Open a normal website and try again.</div>';
      el.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Fill this page';
    }
  }

  // ---------------------------------------------------------- init
  renderGroups();
  chrome.storage.local.get(['profile', 'custom', 'overwrite'], (d) => {
    profile = d.profile || {};
    document.querySelectorAll('[data-key]').forEach((i) => { i.value = profile[i.dataset.key] || ''; });
    $('custom').value = d.custom || '';
    $('overwrite').checked = !!d.overwrite;
  });
  $('custom').addEventListener('input', queueSave);
  $('overwrite').addEventListener('change', queueSave);
  $('fill').addEventListener('click', fill);
})();
