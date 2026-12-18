// Decorative counter-scrolling marquee word bands.
export default function Marquee({ words = [], variant = 'solid', className = '', speed = 28, compact = false }) {
  const render = (arr, key) => (
    <div key={key} className="flex shrink-0 items-center">
      {arr.map((w, i) => (
        <span key={`${key}-${i}`} className="flex items-center">
          <span className={`whitespace-nowrap font-display font-bold leading-none tracking-tight ${
            compact ? 'px-5 text-[clamp(1.9rem,4.3vw,3.4rem)]' : 'px-6 text-[clamp(2.6rem,7vw,6rem)]'
          } ${
            variant === 'outline' ? 'text-stroke' : 'text-white/90'
          }`}>{w}</span>
          <span className={compact ? 'mx-3.5 text-xl text-cyan-400/60' : 'mx-4 text-2xl text-cyan-400/60'}>✦</span>
        </span>
      ))}
    </div>
  );

  const doubled = [...words, ...words];
  return (
    <div className={`relative z-10 overflow-hidden border-y border-white/6 ${compact ? 'py-3.5' : 'py-6'} ${className}`} style={{ maskImage: 'linear-gradient(90deg,transparent,#000 12%,#000 88%,transparent)', WebkitMaskImage: 'linear-gradient(90deg,transparent,#000 12%,#000 88%,transparent)' }}>
      <div className="marquee-track" style={{ animation: `marquee ${speed}s linear infinite` }}>
        {render(doubled, 'a')}
        {render(doubled, 'b')}
      </div>
    </div>
  );
}