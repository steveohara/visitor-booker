// The front page's only script (same-origin, so the page's content security policy allows it). The page works without it.
(() => {
  'use strict';
  document.documentElement.classList.add('js');

  // A device that has signed in to a board before remembers it (the app keeps its address as `vboard`): offer a way straight back.
  try {
    const slug = localStorage.getItem('vboard') || '';
    if (/^[a-z0-9]{6,32}$/.test(slug)) {
      for (const a of document.querySelectorAll('[data-board-link]')) { a.href = '/b/' + slug + '/'; a.hidden = false; }
    }
  } catch { /* storage may be blocked: the page is the same without it */ }

  // Sections fade up once as they arrive. Nothing is hidden for anyone whose browser cannot do this or who prefers less movement.
  const items = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { for (const el of items) el.classList.add('in'); return; }
  const seen = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px' });
  for (const el of items) seen.observe(el);
})();
