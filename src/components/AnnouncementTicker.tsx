import React from 'react';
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
  const cleanItems = announcements.map((a) => a.trim()).filter(Boolean);
  if (cleanItems.length === 0) return null;

  // Duplicate list to form seamless infinite horizontal marquee
  const repeated = [...cleanItems, ...cleanItems];

  return (
    <footer
      className="relative z-20 shrink-0 flex items-center overflow-hidden select-none"
      style={{
        height: `${Math.round(44 * Math.min(Math.max(fontScale, 0.9), 1.3))}px`,
        borderTop: `1px solid ${theme.border}`,
        backgroundColor: theme.isDark
          ? `rgba(${theme.scrimBase}, 0.92)`
          : `rgba(${theme.scrimBase}, 0.94)`,
      }}
      aria-label="教会通知公告"
    >
      {/* Left fixed label */}
      <div
        className="shrink-0 h-full px-5 flex items-center font-semibold tracking-wider whitespace-nowrap z-10"
        style={{
          backgroundColor: accent,
          color: theme.accentTextOnFill,
          fontSize: `${0.85 * Math.min(fontScale, 1.2)}rem`,
        }}
      >
        通知提醒
      </div>

      {/* Scrolling marquee track */}
      <div className="flex-1 overflow-hidden">
        <div
          className={`animate-marquee ${paused ? 'paused' : ''}`}
          style={
            {
              '--ticker-duration': `${speedSec}s`,
            } as React.CSSProperties
          }
        >
          {repeated.map((text, idx) => (
            <div
              key={`${idx}-${text.slice(0, 8)}`}
              className="flex items-center shrink-0 whitespace-nowrap"
              style={{
                color: theme.textPrimary,
                fontSize: `${0.92 * Math.min(fontScale, 1.25)}rem`,
              }}
            >
              <span className="px-6">{text}</span>
              <span
                className="inline-block"
                style={{color: accent}}
                aria-hidden="true"
              >
                ◆
              </span>
            </div>
          ))}
        </div>
      </div>
    </footer>
  );
};
