import React from 'react';
import {ChurchProfile, DisplaySettings, ServiceSession, ThemePalette} from '../types/roster';

interface DisplayHeaderProps {
  profile: ChurchProfile;
  sessions: ServiceSession[];
  activeSession: ServiceSession;
  onSelectSession: (id: string) => void;
  theme: ThemePalette;
  accent: string;
  settings: DisplaySettings;
  now: Date;
  stats: {
    groupCount: number;
    roleCount: number;
    servingPeopleCount: number;
    neededCount: number;
  };
}

function formatClock(date: Date): {time: string; dateStr: string; weekday: string} {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  return {
    time: `${hours}:${minutes}:${seconds}`,
    dateStr: `${year}年${month}月${day}日`,
    weekday: weekdays[date.getDay()],
  };
}

export const DisplayHeader: React.FC<DisplayHeaderProps> = ({
  profile,
  sessions,
  activeSession,
  onSelectSession,
  theme,
  accent,
  settings,
  now,
  stats,
}) => {
  const {time, dateStr, weekday} = formatClock(now);
  const titleFontClass = settings.fontStyle === 'serif' ? 'font-display-serif' : 'font-display-sans';
  const scale = settings.fontScale;

  const paddingY =
    settings.density === 'compact' ? 'py-3.5' : settings.density === 'spacious' ? 'py-6' : 'py-5';

  return (
    <header
      className={`relative z-20 shrink-0 px-6 md:px-10 lg:px-12 ${paddingY}`}
      style={{
        borderBottom: settings.showHeaderDivider ? `1px solid ${theme.border}` : 'none',
        backgroundColor: settings.useBackdropImage
          ? `rgba(${theme.scrimBase}, 0.72)`
          : 'transparent',
        backdropFilter: settings.useBackdropImage ? 'blur(8px)' : 'none',
      }}
    >
      <div className="max-w-[1920px] mx-auto flex flex-col gap-4">
        {/* Main row: Identity + Session + Live Clock */}
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div className="flex items-start gap-4 min-w-0">
            {/* Subtle minimal sanctuary arch/cross emblem */}
            <svg
              viewBox="0 0 36 44"
              className="shrink-0 mt-1"
              style={{
                width: `${Math.round(30 * Math.min(scale, 1.25))}px`,
                height: `${Math.round(36 * Math.min(scale, 1.25))}px`,
                color: accent,
              }}
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M18 4C11 4 5 10.5 5 18.5V40H31V18.5C31 10.5 25 4 18 4Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeOpacity="0.6"
              />
              <line x1="18" y1="12" x2="18" y2="32" stroke="currentColor" strokeWidth="1.8" />
              <line x1="11.5" y1="19" x2="24.5" y2="19" stroke="currentColor" strokeWidth="1.8" />
            </svg>

            <div className="min-w-0">
              <div
                className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs md:text-sm tracking-wider"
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
                className={`${titleFontClass} font-semibold tracking-wide leading-tight mt-1`}
                style={{
                  color: theme.textPrimary,
                  fontSize: `clamp(1.5rem, ${2.2 * scale}vw, ${2.85 * scale}rem)`,
                  textWrap: 'balance',
                }}
              >
                {profile.eventTitle}
              </h1>
            </div>
          </div>

          {/* Right side: Live clock & concise roster overview */}
          <div className="flex items-end gap-8 shrink-0">
            {settings.showClock && (
              <div className="text-right">
                <div
                  className="tabular-nums font-medium tracking-wider leading-none"
                  style={{
                    color: theme.textPrimary,
                    fontSize: `clamp(1.6rem, ${2.2 * scale}vw, ${2.75 * scale}rem)`,
                  }}
                >
                  {time}
                </div>
                <div
                  className="tabular-nums text-xs md:text-sm mt-1.5 tracking-wide"
                  style={{color: theme.textMuted}}
                >
                  {dateStr} · {weekday}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Second row: Session tabs (if multiple), sermon metadata, and scripture */}
        <div
          className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2.5 pt-3"
          style={{borderTop: `1px solid ${theme.border}`}}
        >
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {/* Functional session switcher buttons */}
            {sessions.length > 1 && (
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

            {/* Sermon info as unboxed metadata */}
            {settings.showSermonInfo && (activeSession.sermonTitle || activeSession.speaker) && (
              <div
                className="flex items-center gap-2 text-sm whitespace-nowrap"
                style={{color: theme.textSecondary}}
              >
                {activeSession.sermonTitle && (
                  <span>
                    <span style={{color: theme.textMuted}}>证道：</span>
                    {activeSession.sermonTitle}
                  </span>
                )}
                {activeSession.speaker && (
                  <>
                    <span style={{color: theme.textMuted}} aria-hidden="true">
                      ·
                    </span>
                    <span>{activeSession.speaker}</span>
                  </>
                )}
              </div>
            )}

            {/* Quiet roster count summary */}
            <div
              className="flex items-center gap-2 text-xs md:text-sm tabular-nums whitespace-nowrap shrink-0"
              style={{color: theme.textMuted}}
            >
              <span>{stats.roleCount} 个岗位</span>
            </div>
          </div>

          {settings.showScripture && profile.scripture && (
            <p
              className={`${titleFontClass} text-xs md:text-sm lg:text-base tracking-wide whitespace-nowrap truncate max-w-full lg:max-w-[52%]`}
              style={{color: theme.textSecondary}}
            >
              「{profile.scripture}」
              {profile.scriptureRef && (
                <span className="ml-2 text-xs md:text-sm" style={{color: theme.textMuted}}>
                  — {profile.scriptureRef}
                </span>
              )}
            </p>
          )}
        </div>
      </div>
    </header>
  );
};
