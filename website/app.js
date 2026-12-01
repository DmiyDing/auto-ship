document.querySelector('#copy').addEventListener('click', async () => {
  const text = document.querySelector('#install-prompt').textContent;
  const status = document.querySelector('#copy-status');
  try { await navigator.clipboard.writeText(text); status.textContent = '已复制，把提示词发给你的 AI 即可。'; }
  catch { const range = document.createRange(); range.selectNodeContents(document.querySelector('#install-prompt')); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); status.textContent = '请按 Ctrl+C / ⌘C 复制已选中的提示词。'; }
});
