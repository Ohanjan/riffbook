// Runs before the page is drawn, so dark mode never flashes white first.
(function () {
  var m = 'system';
  try { m = localStorage.getItem('rb.mode') || 'system'; } catch (e) { /* storage blocked */ }
  var dark = m === 'dark' || (m !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.mode = dark ? 'dark' : 'light';
})();
