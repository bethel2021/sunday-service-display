import React, {useLayoutEffect, useRef} from 'react';
import {ChurchProfile, DisplaySettings, ServiceSession, ThemePalette} from '../types/roster';
import {AnnouncementTicker} from './AnnouncementTicker';

interface AutoFitLineProps {
  children: React.ReactNode;
  watchKey: string;
  scale: number;
  className?: string;
  style?: React.CSSProperties;
}

/** Measures the available width and shrinks font-size just enough so full text stays on one line */
const AutoFitLine: React.FC<AutoFitLineProps> = ({
  children,
  watchKey,
  scale,
  className = '',
  style,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const textEl = textRef.current;
    if (!container || !textEl) return;

    let rafId = 0;
    let lastWidth = -1;

    const fit = (force = false) => {
      const available = container.clientWidth;
      if (available <= 0) return;
      if (!force && Math.abs(available - lastWidth) < 1) return;
      lastWidth = available;

      const targetPx = Math.min(Math.max(available * 0.024 * scale, 16 * scale), 25 * scale);
      textEl.style.fontSize = `${targetPx}px`;
      const needed = textEl.scrollWidth;
      if (needed > available) {
        const fitted = Math.max(9.5, (targetPx * available * 0.985) / needed);
        textEl.style.fontSize = `${fitted.toFixed(1)}px`;
      }
    };

    const scheduleFit = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        fit(false);
      });
    };

    fit(true);
    const ro = new ResizeObserver(scheduleFit);
    ro.observe(container);
    let disposed = false;
    if (document.fonts?.ready) {
      document.fonts.ready
        .then(() => {
          if (!disposed) fit(true);
        })
        .catch(() => {});
    }
    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [watchKey, scale]);

  return (
    <div ref={containerRef} className="w-full min-w-0 flex justify-center overflow-hidden">
      <span
        ref={textRef}
        className={`inline-block whitespace-nowrap leading-tight ${className}`}
        style={style}
      >
        {children}
      </span>
    </div>
  );
};

interface DisplayHeaderProps {
  profile: ChurchProfile;
  sessions: ServiceSession[];
  activeSession: ServiceSession;
  onSelectSession: (id: string) => void;
  theme: ThemePalette;
  accent: string;
  settings: DisplaySettings;
  tickerPaused: boolean;
}

export const DisplayHeader: React.FC<DisplayHeaderProps> = ({
  profile,
  sessions,
  activeSession,
  onSelectSession,
  theme,
  accent,
  settings,
  tickerPaused,
}) => {
  const titleFontClass = settings.fontStyle === 'serif' ? 'font-display-serif' : 'font-display-sans';
  const scale = settings.fontScale;

  const paddingY =
    settings.density === 'compact' ? 'py-2' : settings.density === 'spacious' ? 'py-3.5' : 'py-2.5';

  return (
    <header
      className={`relative z-20 shrink-0 px-3 sm:px-6 md:px-8 lg:px-12 ${paddingY}`}
      style={{
        borderBottom: settings.showHeaderDivider ? `1px solid ${theme.border}` : 'none',
        backgroundColor: settings.useBackdropImage
          ? `rgba(${theme.scrimBase}, 0.72)`
          : 'transparent',
        backdropFilter: settings.useBackdropImage ? 'blur(8px)' : 'none',
      }}
    >
      <div className="max-w-[1920px] mx-auto flex flex-col gap-1.5">
        {/* Centered identity & main title responsive across phone and desktop */}
        <div className="flex flex-col items-center text-center min-w-0">
          <div
            className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-xs md:text-sm tracking-wider leading-tight"
            style={{color: theme.textMuted}}
          >
            <span className="font-medium" style={{color: accent}}>
              {profile.name}
            </span>
            {sessions.length === 1 && activeSession.name && (
              <>
                <span aria-hidden="true">·</span>
                <span>{activeSession.name}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{activeSession.dateLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{activeSession.timeRange}</span>
            {activeSession.location && (
              <>
                <span aria-hidden="true">·</span>
                <span>{activeSession.location}</span>
              </>
            )}
          </div>

          <h1
            className={`${titleFontClass} font-semibold tracking-wide leading-tight mt-0.5 mb-0 text-center whitespace-nowrap max-w-full`}
            style={{
              color: theme.textPrimary,
              fontSize: `clamp(${(1.25 * Math.min(scale, 1.35)).toFixed(2)}rem, ${(2.4 * scale).toFixed(2)}vw, ${(2.85 * scale).toFixed(2)}rem)`,
            }}
          >
            {profile.eventTitle}
          </h1>
        </div>

        {/* Announcement ticker: placed below main title and above sermon */}
        {settings.showTicker && (
          <AnnouncementTicker
            announcements={profile.announcements}
            theme={theme}
            accent={accent}
            speedSec={settings.tickerSpeed}
            paused={tickerPaused}
            fontScale={settings.fontScale}
          />
        )}

        {/* Second row: Session tabs (only when manual multi-session mode) and sermon metadata */}
        {(() => {
          const hasDatedSessions = sessions.some(
            (s) => typeof s.serviceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.serviceDate)
          );
          const showSessionNav =
            sessions.length > 1 && !(settings.autoSwitchByDate !== false && hasDatedSessions);
          const showSermon =
            settings.showSermonInfo && Boolean(activeSession.sermonTitle || activeSession.speaker);
          if (!showSessionNav && !showSermon) return null;
          return (
            <div
              className={`flex flex-wrap items-center justify-center gap-x-6 gap-y-2 ${
                settings.showTicker ? 'pt-0' : 'pt-1.5'
              }`}
              style={{borderTop: settings.showTicker ? 'none' : `1px solid ${theme.border}`}}
            >
              {/* Functional session switcher buttons */}
              {showSessionNav && (
                <nav className="flex items-center gap-1" aria-label="场次切换">
                  {sessions.map((session) => {
                    const isActive = session.id === activeSession.id;
                    return (
                      <button
                        key={session.id}
                        type="button"
                        onClick={() => onSelectSession(session.id)}
                        className="px-3 py-1.5 text-sm whitespace-nowrap shrink-0 rounded-md transition-colors cursor-pointer focus:outline-none focus-visible:ring-2"
                        style={{
                          color: isActive ? theme.accentTextOnFill : theme.textSecondary,
                          backgroundColor: isActive ? accent : 'transparent',
                          fontWeight: isActive ? 600 : 400,
                        }}
                      >
                        {session.name}
                      </button>
                    );
                  })}
                </nav>
              )}

              {/* Sermon info: speaker placed before sermon title, auto-scaled on one line */}
              {showSermon && (
                <AutoFitLine
                  watchKey={`${activeSession.speaker || ''}|${activeSession.sermonTitle || ''}|${settings.fontStyle}`}
                  scale={scale}
                  className="font-normal tracking-wide"
                  style={{color: theme.textPrimary}}
                >
                  <span style={{color: accent}}>证道：</span>
                  {activeSession.speaker && <span>{activeSession.speaker}</span>}
                  {activeSession.speaker && activeSession.sermonTitle && (
                    <span className="mx-1" style={{color: theme.textMuted}} aria-hidden="true">
                      ·
                    </span>
                  )}
                  {activeSession.sermonTitle && <span>{activeSession.sermonTitle}</span>}
                </AutoFitLine>
              )}
            </div>
          );
        })()}
      </div>
    </header>
  );
};
