// Subtle motion across the site: headings, text, cards and photos ease in as they scroll into view.
// Elements that already have their own entrance ([data-reveal], the staircase, the home hero) are left alone.
(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduced.matches || !('IntersectionObserver' in window) || !Element.prototype.animate) return;

  const ease = 'cubic-bezier(.2,.7,.2,1)';
  const TEXT = 'main .statement, main .section-label, main .section-description, .pj-text p, .ct-big, .sector-count';
  const CARD = '.project, .wk, .svc, .sx-list, .sx-media, .pj-photo, .pj-facts > *, .ct-card, .more-link, .pj-nav-item, .enquiry';
  const PHOTO = '.project-photo, .wk-photo, .pj-photo img, .svc-img, .branch-photo';
  const SKIP = '[data-reveal], .hero-story, .pmap, .stairs, .stairs-phases, .sx-more';

  const seen = new WeakSet();
  const kind = new WeakMap();

  function play(el, order) {
    const delay = Math.min(order, 6) * 90;
    const k = kind.get(el);
    el.style.removeProperty('opacity');
    // Only opacity and transform are animated: the GPU handles them without repainting the page.
    if (k === 'statement') {
      el.animate(
        [{ opacity: 0, transform: 'translateY(.45em)' }, { opacity: 1, transform: 'none' }],
        { duration: 1100, delay, easing: ease, fill: 'backwards' },
      );
    } else if (k === 'text') {
      el.animate(
        [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }],
        { duration: 800, delay: delay + 120, easing: ease, fill: 'backwards' },
      );
    } else if (k === 'card') {
      el.animate(
        [{ opacity: 0, transform: 'translateY(40px)' }, { opacity: 1, transform: 'none' }],
        { duration: 950, delay, easing: ease, fill: 'backwards' },
      );
    } else if (k === 'photo') {
      // Start from the photo's own resting transform (some are already scaled slightly), so the
      // animation stays on the compositor ('add' compositing would push it back to the main thread).
      const base = getComputedStyle(el).transform;
      const rest = base && base !== 'none' ? base : 'scale(1)';
      el.animate(
        [{ transform: `${rest} scale(1.08)` }, { transform: rest }],
        { duration: 1500, delay, easing: ease, fill: 'backwards' },
      );
    }
  }

  const observer = new IntersectionObserver((entries) => {
    const batch = entries.filter((e) => e.isIntersecting).map((e) => e.target);
    batch.sort((a, b) => {
      const ra = a.getBoundingClientRect(); const rb = b.getBoundingClientRect();
      return (ra.top - rb.top) || (ra.left - rb.left);
    });
    const order = new Map();
    batch.forEach((el) => {
      observer.unobserve(el);
      const k = kind.get(el) === 'photo' ? 'p' : 'x';
      const n = order.get(k) || 0;
      order.set(k, n + 1);
      play(el, n);
    });
  }, { threshold: 0.05 });

  function add(el, k) {
    if (seen.has(el) || el.closest(SKIP)) return;
    seen.add(el);
    kind.set(el, k);
    if (k !== 'photo') el.style.opacity = '0';
    observer.observe(el);
  }

  function scan(root = document) {
    root.querySelectorAll(TEXT).forEach((el) => add(el, el.classList.contains('statement') ? 'statement' : 'text'));
    root.querySelectorAll(CARD).forEach((el) => add(el, 'card'));
    root.querySelectorAll(PHOTO).forEach((el) => { if (!el.closest('[data-reveal]') || el.classList.contains('branch-photo')) { seen.has(el) || (seen.add(el), kind.set(el, 'photo'), observer.observe(el)); } });
  }

  scan();
  // Project grids and galleries are built by script after load.
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; scan(); });
  }).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });

  // Safety: never leave anything hidden if the observer misses it (e.g. printing, odd layouts).
  window.addEventListener('beforeprint', () => document.querySelectorAll('[style*="opacity: 0"]').forEach((el) => el.style.removeProperty('opacity')));
})();
