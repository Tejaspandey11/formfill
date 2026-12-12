(function () {
  'use strict';
  const M = window.FormFillMatcher;
  const $ = (id) => document.getElementById(id);

  let profile = {};
  let saveTimer;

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
      if (chrome.runtime.lastError) {
        const status = $('saved');
        status.textContent = 'Could not save';
        status.classList.add('on', 'error');
        return;
      }
      const status = $('saved');
      status.textContent = 'Saved';
      status.classList.remove('error');
      status.classList.add('on');
      setTimeout(() => status.classList.remove('on'), 1200);
    });
  }

  renderGroups();
  chrome.storage.local.get(['profile', 'custom', 'overwrite'], (data) => {
    if (chrome.runtime.lastError) {
      const status = $('saved');
      status.textContent = 'Could not load saved details';
      status.classList.add('on', 'error');
      return;
    }
    profile = data.profile || {};
    document.querySelectorAll('[data-key]').forEach((input) => {
      input.value = profile[input.dataset.key] || '';
    });
    $('custom').value = data.custom || '';
    $('overwrite').checked = !!data.overwrite;
  });
  $('custom').addEventListener('input', queueSave);
  $('overwrite').addEventListener('change', queueSave);
})();
