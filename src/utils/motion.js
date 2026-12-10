import { useEffect } from 'react';

const REVEAL_SELECTOR = [
  '.section-block > *',
  '.fleet-card',
  '.bento-tile',
  '.kpi-tile',
  '.showcase-card',
  '.showcase-media',
  '.review-card',
  '.panel-card'
].join(',');

// Fade/slide elements in as they enter the viewport. Re-scans whenever `dep`
// changes (view switches) and watches the DOM for newly rendered cards.
export function useRevealOnScroll(dep) {
  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
    );

    const scan = () => {
      const nodes = document.querySelectorAll(REVEAL_SELECTOR);
      let i = 0;
      nodes.forEach((el) => {
        if (el.dataset.revealBound) return;
        el.dataset.revealBound = '1';
        // Already on screen at mount: show immediately (no flash of hidden content).
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.92) {
          el.classList.add('reveal', 'is-visible');
          return;
        }
        el.classList.add('reveal');
        el.style.setProperty('--reveal-delay', `${(i % 3) * 80}ms`);
        i += 1;
        io.observe(el);
      });
    };

    scan();
    const mo = new MutationObserver(() => scan());
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, [dep]);
}
