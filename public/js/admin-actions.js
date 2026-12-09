// Shared feedback for admin operations. Lock synchronously, before any await.
(function (global) {
  const pending = new Set();
  const versions = new Map();
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function status(element, message, error = false) {
    if (!element) return;
    let line = element.querySelector('[data-action-status]');
    if (!line) {
      line = document.createElement('div');
      line.dataset.actionStatus = '';
      line.className = 'status-line';
      line.setAttribute('role', 'status');
      line.setAttribute('aria-live', 'polite');
      element.prepend(line);
    }
    line.textContent = message;
    line.dataset.state = error ? 'error' : element.getAttribute('aria-busy') === 'true' ? 'loading' : 'success';
  }
  function notify(message, error = false) {
    let notice = document.getElementById('adminActionNotice');
    if (!notice) {
      notice = document.createElement('div'); notice.id = 'adminActionNotice';
      notice.setAttribute('role', 'status'); notice.setAttribute('aria-live', 'polite');
      notice.style.cssText = 'position:fixed;bottom:90px;left:16px;right:16px;z-index:2100;padding:12px 16px;border-radius:8px;background:var(--surface-2);color:var(--text);border:1px solid var(--border);pointer-events:none;';
      document.body.appendChild(notice);
    }
    notice.hidden = false; notice.textContent = message;
    notice.style.borderColor = error ? 'var(--danger)' : 'var(--border)';
    clearTimeout(notice.hideTimer); notice.hideTimer = setTimeout(() => { notice.hidden = true; }, 6000);
  }
  async function run(key, elements, label, action) {
    if (pending.has(key)) return;
    pending.add(key);
    const rows = [...new Set(elements.filter(Boolean))];
    const controls = rows.flatMap(row => [...row.querySelectorAll('button, input, select, textarea')]).map(el => [el, el.disabled]);
    rows.forEach(row => { row.setAttribute('aria-busy', 'true'); status(row, label); });
    controls.forEach(([el]) => { el.disabled = true; });
    notify(label);
    try { return await action(); }
    catch (error) {
      const message = error.message || 'Something went wrong. Please try again.';
      rows.forEach(row => status(row, message, true));
      notify(message, true);
    } finally {
      pending.delete(key);
      rows.forEach(row => row.removeAttribute('aria-busy'));
      controls.forEach(([el, disabled]) => { el.disabled = disabled; });
      const notice = document.getElementById('adminActionNotice');
      if (notice?.textContent === label) notice.hidden = true;
    }
  }
  function rows(attribute, id) {
    return [...document.querySelectorAll(`[${attribute}]`)].filter(el => el.getAttribute(attribute) === String(id));
  }
  function removeRows(attribute, id, containerId, emptyMessage) {
    rows(attribute, id).forEach(row => row.remove());
    const container = document.getElementById(containerId);
    if (container && !container.querySelector(`[${attribute}]`)) container.innerHTML = `<div class="empty-state"><div class="empty-state__title">${escape(emptyMessage)}</div></div>`;
  }
  function loading(container, message) {
    if (container) container.innerHTML = `<div class="loading-state" role="status"><span class="loading-state__spinner" aria-hidden="true"></span>${escape(message)}</div>`;
  }
  const version = key => versions.get(key) || 0;
  const invalidate = key => { versions.set(key, version(key) + 1); };
  global.AdminActions = { run, status, notify, rows, removeRows, loading, escape, version, invalidate, isPending: key => pending.has(key), hasPending: prefix => [...pending].some(key => key.startsWith(prefix)) };
})(window);
