(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);

  function parseCustom(text) {
    return text.split('\n').map((line) => {
      const i = line.indexOf('=');
      if (i < 0) return null;
      const syn = line.slice(0, i).split(',').map((s) => s.trim()).filter(Boolean);
      const value = line.slice(i + 1).trim();
      return syn.length && value ? { syn, value } : null;
    }).filter(Boolean);
  }

  async function fill() {
    const btn = $('fill');
    const status = $('status');
    btn.disabled = true;
    btn.textContent = 'Filling...';
    status.textContent = '';

    try {
      const data = await new Promise((resolve, reject) => {
        chrome.storage.local.get(['profile', 'custom', 'overwrite'], (saved) => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(saved);
        });
      });
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || tab.id === undefined) throw new Error('No active tab');

      const target = { tabId: tab.id, allFrames: true };
      await chrome.scripting.executeScript({ target, files: ['matcher.js', 'content.js'] });
      const frames = await chrome.scripting.executeScript({
        target,
        func: (profile, custom, overwrite) =>
          (window.__ffRun ? window.__ffRun(profile, custom, overwrite) : null),
        args: [
          data.profile || {},
          parseCustom(data.custom || ''),
          { overwrite: !!data.overwrite },
        ],
      });
      const results = frames.map((frame) => frame.result).filter(Boolean);
      const scanned = results.reduce((sum, result) => sum + result.scanned, 0);
      const filled = results.reduce((sum, result) => sum + result.filled.length, 0);
      const alreadyFilled = results.reduce((sum, result) => sum + result.alreadyFilled, 0);

      if (!scanned && !alreadyFilled) status.textContent = 'No form fields found on this page.';
      else if (!filled && alreadyFilled) status.textContent = 'No empty fields to fill.';
      else status.textContent = `Filled ${filled} field${filled === 1 ? '' : 's'}.`;
    } catch (error) {
      status.textContent = 'Could not fill this page. Try a regular website form.';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Fill this page';
    }
  }

  $('fill').addEventListener('click', fill);
  $('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
})();
