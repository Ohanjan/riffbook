// Fills the site name and contact address on the legal pages from js/config.js.
(function () {
  const C = window.RB_CONFIG || {};
  document.querySelectorAll('[data-name]').forEach((n) => { n.textContent = C.name || 'Riffbook'; });
  document.querySelectorAll('[data-contact]').forEach((n) => {
    if (C.contactEmail) {
      const a = document.createElement('a');
      a.href = 'mailto:' + C.contactEmail;
      a.textContent = C.contactEmail;
      n.replaceChildren(a);
    } else {
      n.textContent = '[[FILL IN: contact email]]';
      n.className = 'fill';
    }
  });
  if (C.name) document.title = document.title.replace(/Riffbook/g, C.name);
})();
