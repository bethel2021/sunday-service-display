import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ThemePalette} from '../types/roster';

interface AnnouncementTickerProps {
  announcements: string[];
  theme: ThemePalette;
  accent: string;
  speedSec: number;
  paused: boolean;
  fontScale: number;
}

export const AnnouncementTicker: React.FC<AnnouncementTickerProps> = ({
  announcements,
  theme,
  accent,
  speedSec,
  paused,
  fontScale,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const singleGroupRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef<number>(0);
  const singleWidthRef = useRef<number>(0);
  const pausedRef = useRef<boolean>(paused);
  const speedRef = useRef<number>(speedSec);
  const [cloneCount, setCloneCount] = useState<number>(2);

  pausedRef.current = paused;
  speedRef.current = speedSec;

  const cleanItems = useMemo(
    () => announcements.map((a) => a.trim()).filter(Boolean),
    [announcements]
  );

  // Measure single-group width and guarantee enough copies to fill wide TVs seamlessly
  useEffect(() => {
    const measure = () => {
      const vp = viewportRef.current;
      const group = singleGroupRef.current;
      if (!vp || !group) return;
      const gw = group.offsetWidth;
      const vw = vp.clientWidth;
      if (gw > 0) {
        singleWidthRef.current = gw;
        if (offsetRef.current >= gw) {
          offsetRef.current = offsetRef.current % gw;
        }
        const needed = Math.max(2, Math.ceil((vw * 1.5) / gw) + 1);
        setCloneCount((prev) => (prev === needed ? prev : Math.min(needed, 12)));
      }
    };

    let rafId = 0;
    const scheduleMeasure = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        measure();
      });
    };

    measure();
    const ro = new ResizeObserver(scheduleMeasure);
    if (viewportRef.current) ro.observe(viewportRef.current);
    if (singleGroupRef.current) ro.observe(singleGroupRef.current);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [cleanItems, fontScale]);

  // Silky GPU-composited requestAnimationFrame loop (no CSS keyframe resets or play-state freezes)
  useEffect(() => {
    if (cleanItems.length === 0) return;

    let rafId = 0;
    let lastTime = performance.now();

    const onVisibilityChange = () => {
      lastTime = performance.now();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const step = (time: number) => {
      const dt = Math.min(Math.max((time - lastTime) / 1000, 0), 0.05);
      lastTime = time;

      const track = trackRef.current;
      const singleWidth = singleWidthRef.current;

      if (track && singleWidth > 0 && !pausedRef.current) {
        // Consistent readable speed driven by the slider (higher speedSec = gentler)
        const pxPerSec = Math.max(28, Math.min(140, 2400 / Math.max(speedRef.current, 18)));
        offsetRef.current += pxPerSec * dt;
        if (offsetRef.current >= singleWidth) {
          offsetRef.current -= singleWidth;
        }
        track.style.transform = `translate3d(-${offsetRef.current.toFixed(2)}px, 0, 0)`;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [cleanItems.length]);

  if (cleanItems.length === 0) return null;

  const renderGroup = (copyIdx: number) => (
    <div
      key={`copy-${copyIdx}`}
      ref={copyIdx === 0 ? singleGroupRef : undefined}
      className="flex items-center shrink-0"
      aria-hidden={copyIdx > 0}
    >
      {cleanItems.map((text, idx) => (
        <div
          key={`${copyIdx}-${idx}`}
          className="flex items-center shrink-0 whitespace-nowrap"
          style={{
            color: theme.textPrimary,
            fontSize: `${0.88 * Math.min(fontScale, 1.25)}rem`,
          }}
        >
          <span className="px-6">{text}</span>
          <span className="inline-block" style={{color: accent}} aria-hidden="true">
            ◆
          </span>
        </div>
      ))}
    </div>
  );

  return (
    <div
      role="region"
      className="relative z-20 shrink-0 w-full flex items-center overflow-hidden select-none rounded-md"
      style={{
        height: `${Math.round(38 * Math.min(Math.max(fontScale, 0.9), 1.3))}px`,
        border: `1px solid ${theme.border}`,
        backgroundColor: theme.isDark
          ? `rgba(${theme.scrimBase}, 0.86)`
          : `rgba(${theme.scrimBase}, 0.92)`,
      }}
      aria-label="教会通知公告"
    >
      {/* Left fixed label */}
      <div
        className="shrink-0 h-full px-4 sm:px-5 flex items-center font-semibold tracking-wider whitespace-nowrap z-10"
        style={{
          backgroundColor: accent,
          color: theme.accentTextOnFill,
          fontSize: `${0.82 * Math.min(fontScale, 1.2)}rem`,
        }}
      >
        通知提醒
      </div>

      {/* Smooth rAF marquee viewport */}
      <div
        ref={viewportRef}
        className="flex-1 overflow-hidden h-full flex items-center"
        style={{contain: 'layout paint style'}}
      >
        <div
          ref={trackRef}
          className="flex items-center whitespace-nowrap will-change-transform"
          style={{
            transform: 'translate3d(0, 0, 0)',
            backfaceVisibility: 'hidden',
          }}
        >
          {Array.from({length: cloneCount}, (_, i) => renderGroup(i))}
        </div>
      </div>
    </div>
  );
};
