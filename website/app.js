const button = document.querySelector('#copy');
button?.addEventListener('click', async () => {
  const prompt = document.querySelector('#install-prompt');
  const status = document.querySelector('#copy-status');
  try { await navigator.clipboard.writeText(prompt.textContent); status.textContent = button.dataset.copied; }
  catch { const range = document.createRange(); range.selectNodeContents(prompt); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); status.textContent = button.dataset.fallback; }
});
