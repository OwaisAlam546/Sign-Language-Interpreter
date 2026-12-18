// Top scroll-progress bar + bottom-right scroll percentage pill (zero React scroll churn).
import { useEffect, useRef } from 'react';

export default function ScrollProgress() {
  const barRef = useRef(null);
  const pctRef = useRef(null);

  useEffect(() => {
    let raf = 0;
    let maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    let lastPct = -1;

    const updateMax = () => {
      maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    };

    const draw = () => {
      raf = 0;
      const y = typeof window.__lenis?.scroll === 'number' ? window.__lenis.scroll : window.scrollY;
      const p = maxScroll > 0 ? Math.min(100, Math.max(0, (y / maxScroll) * 100)) : 0;
      if (barRef.current) barRef.current.style.transform = `scaleX(${p / 100})`;
      const rounded = Math.round(p);
      if (rounded !== lastPct && pctRef.current) {
        lastPct = rounded;
        pctRef.current.textContent = String(rounded);
      }
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };

    const onResize = () => {
      updateMax();
      onScroll();
    };

    let ro;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onResize);
      ro.observe(document.documentElement);
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    draw();

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <>
      <div
        aria-hidden="true"
        className="fixed left-0 top-0 z-[95] h-[2.5px] w-full origin-left scale-x-0 bg-gradient-to-r from-[#00D9FF] via-[#83E8F5] to-[#168BFF] shadow-[0_0_10px_var(--glow-cyan)] will-change-transform"
        ref={barRef}
      />
      <div
        aria-hidden="true"
        className="glass-card fixed bottom-6 right-6 z-[95] hidden items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3.5 py-1.5 font-mono text-[11px] tracking-widest text-[var(--accent-cyan)] backdrop-blur-xl shadow-lg md:flex"
      >
        <span ref={pctRef} className="tabular-nums font-semibold">0</span>
        <span className="text-[var(--text-sub)]">/100</span>
      </div>
    </>
  );
}
