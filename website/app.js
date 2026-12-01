async function copyText(text, fallbackEl) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (fallbackEl) {
      const range = document.createRange();
      range.selectNodeContents(fallbackEl);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    return false;
  }
}

const mainCopy = document.querySelector('#copy');
mainCopy?.addEventListener('click', async () => {
  const prompt = document.querySelector('#install-prompt');
  const status = document.querySelector('#copy-status');
  if (!prompt || !status) return;
  const ok = await copyText(prompt.textContent, prompt);
  status.textContent = ok ? mainCopy.dataset.copied : mainCopy.dataset.fallback;
});

for (const btn of document.querySelectorAll('[data-copy-target]')) {
  btn.addEventListener('click', async () => {
    const target = document.getElementById(btn.dataset.copyTarget);
    const status = btn.dataset.statusTarget ? document.getElementById(btn.dataset.statusTarget) : null;
    if (!target) return;
    const ok = await copyText(target.textContent, target);
    const msg = ok ? btn.dataset.copied : btn.dataset.fallback;
    if (status) status.textContent = msg;
    const original = btn.dataset.label || btn.textContent;
    btn.dataset.label = original;
    btn.textContent = ok ? (btn.dataset.copiedBtn || 'Copied') : original;
    setTimeout(() => { btn.textContent = original; }, 1800);
  });
}
