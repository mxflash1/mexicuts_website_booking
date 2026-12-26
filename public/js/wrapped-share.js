/* Native sharing only. The image is prepared locally before the user's tap. */
(function () {
  'use strict';
  async function makeCard(recap) {
    const background = new Image();
    background.src = 'images/wrapped-aura.svg';
    await background.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 1080; canvas.height = 1920;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image creation unavailable');
    ctx.drawImage(background, 0, 0, 1080, 1920);
    ctx.textAlign = 'center';
    function text(value, y, size, color = '#b0a6fc', weight = 800) {
      ctx.fillStyle = color; ctx.font = `${weight} ${size}px Arial, sans-serif`;
      ctx.fillText(value, 540, y, 940);
    }
    text('MEXICUTS / WRAPPED 2026', 240, 32, '#f2f1f6');
    text(`${recap.visits} visits.`, 780, 140, '#d3ef84');
    if (Number.isInteger(recap.rank) && recap.rank > 0) text(`Ranked #${recap.rank} for frequency.`, 885, 44, '#d3ef84', 500);
    text(`Every ${Number((recap.averageDays / 7).toFixed(1))} weeks.`, 1100, 90);
    const date = new Intl.DateTimeFormat('en-AU', { timeZone:'Australia/Brisbane', day:'numeric', month:'short', year:'numeric' }).format(new Date(recap.asOf));
    text(`1 Jan – ${date}`, 1320, 28, '#f2f1f6', 400);
    text('mexicuts.au', 1680, 32, '#f2f1f6', 600);
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Image creation failed')), 'image/png'));
  }
  function create(dialog, isAvailable) {
    const share = dialog.querySelector('[data-wrapped-share]');
    const status = dialog.querySelector('[data-wrapped-share-status]');
    let generation = 0, file = null, recapKey = null, busy = false;
    function clear() {
      ++generation; file = null; recapKey = null; busy = false;
      share.disabled = true; share.removeAttribute('aria-busy'); status.textContent = '';
    }
    async function prepare(recap) {
      if (recapKey === recap && file) return;
      clear(); recapKey = recap;
      const token = generation;
      try {
        const blob = await makeCard(recap);
        if (token !== generation || !isAvailable()) return;
        file = new File([blob], 'mexicuts-wrapped-2026.png', { type:'image/png' });
        share.disabled = false;
      } catch (_) {
        if (token === generation) status.textContent = 'Sharing unavailable. Try reopening Wrapped.';
      }
    }
    share.addEventListener('click', async () => {
      if (!file || busy || !isAvailable()) return;
      const token = generation;
      let supported = false;
      try { supported = !!(navigator.share && navigator.canShare?.({ files:[file] })); } catch (_) { /* Unsupported */ }
      if (!supported) { status.textContent = 'Open on a phone that supports sharing.'; return; }
      busy = true; share.disabled = true; share.setAttribute('aria-busy', 'true'); status.textContent = '';
      try {
        await navigator.share({ files:[file], title:'My MexiCuts Wrapped' });
      } catch (error) {
        if (token === generation && error.name !== 'AbortError') status.textContent = 'Couldn’t share. Try again.';
      } finally {
        if (token === generation) { busy = false; share.disabled = false; share.removeAttribute('aria-busy'); }
      }
    });
    clear();
    return { prepare, clear };
  }
  window.MexiWrappedShare = { create, makeCard };
})();
