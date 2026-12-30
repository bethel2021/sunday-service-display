import React, {useEffect, useRef, useState} from 'react';
import {Users, X} from 'lucide-react';
import {ThemePalette} from '../types/roster';
import {formatShortMonthDay} from '../utils/schedule';

export interface VisitorTrackResult {
  visitorNumber: number;
  totalCount: number;
  isNewVisitor: boolean;
  cycleKey: string;
  sessionName: string;
  serviceDate: string;
  windowStart: string;
  windowEnd: string;
}

interface VisitorWelcomeModalProps {
  info: VisitorTrackResult;
  theme: ThemePalette;
  accent: string;
  autoDismissMs?: number;
  pauseOnHover?: boolean;
  onClose: () => void;
}

const DEFAULT_AUTO_DISMISS_MS = 3000;

export const VisitorWelcomeModal: React.FC<VisitorWelcomeModalProps> = ({
  info,
  theme,
  accent,
  autoDismissMs = DEFAULT_AUTO_DISMISS_MS,
  pauseOnHover = true,
  onClose,
}) => {
  const [hovered, setHovered] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isPaused = pauseOnHover && hovered;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (isPaused) return;
    const timer = window.setTimeout(() => onCloseRef.current(), autoDismissMs);
    return () => window.clearTimeout(timer);
  }, [isPaused, autoDismissMs]);

  const startLabel = info.windowStart ? formatShortMonthDay(info.windowStart) : '';
  const endLabel = info.windowEnd ? formatShortMonthDay(info.windowEnd) : '';
  const periodText =
    startLabel && endLabel ? `${startLabel} – ${endLabel}` : info.sessionName || '当前展示周期';

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center px-5"
      style={{backgroundColor: 'rgba(0, 0, 0, 0.42)', backdropFilter: 'blur(3px)'}}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="本周主日事工访问提示"
    >
      <div
        className="relative w-full max-w-[340px] rounded-2xl overflow-hidden shadow-2xl"
        style={{
          backgroundColor: theme.isDark ? 'rgba(15, 23, 42, 0.97)' : 'rgba(255, 255, 255, 0.98)',
          border: `1px solid ${theme.border}`,
          color: theme.textPrimary,
        }}
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => {
          if (pauseOnHover) setHovered(true);
        }}
        onMouseLeave={() => {
          if (pauseOnHover) setHovered(false);
        }}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-opacity hover:opacity-75"
          style={{color: theme.textMuted}}
          aria-label="关闭提示"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="px-6 pt-7 pb-6 flex flex-col items-center text-center">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center mb-4"
            style={{
              backgroundColor: `color-mix(in srgb, ${accent} 14%, transparent)`,
              color: accent,
            }}
            aria-hidden="true"
          >
            <Users className="w-5 h-5" />
          </div>

          <p className="text-xs tracking-wide mb-2" style={{color: theme.textMuted}}>
            {info.sessionName || '本周主日事工安排'}
          </p>

          <div className="flex items-baseline justify-center gap-2 my-1">
            <span className="text-sm font-medium" style={{color: theme.textSecondary}}>
              您是第
            </span>
            <span
              className="text-4xl font-semibold tabular-nums leading-none tracking-tight font-display-serif"
              style={{color: accent}}
            >
              {info.visitorNumber}
            </span>
            <span className="text-sm font-medium" style={{color: theme.textSecondary}}>
              位访客
            </span>
          </div>

          <p className="text-sm font-medium mt-2" style={{color: theme.textPrimary}}>
            查看本周主日事工安排
          </p>

          <p className="text-[11px] leading-relaxed mt-3 tabular-nums" style={{color: theme.textMuted}}>
            统计周期：{periodText}
            <br />
            同一 IP 仅计一次{!info.isNewVisitor ? '（本次未重复计数）' : ''}
          </p>

          <button
            type="button"
            onClick={onClose}
            className="mt-5 h-9 px-7 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-opacity hover:opacity-90"
            style={{backgroundColor: accent, color: theme.accentTextOnFill}}
          >
            开始查看
          </button>
        </div>

        {/* Subtle auto-close progress bar */}
        <div
          className="h-[2px] w-full overflow-hidden"
          style={{backgroundColor: theme.isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)'}}
          aria-hidden="true"
        >
          <span
            className="block h-full origin-left visitor-progress-bar"
            style={{
              backgroundColor: accent,
              animationDuration: `${autoDismissMs}ms`,
              animationPlayState: isPaused ? 'paused' : 'running',
            }}
          />
        </div>
      </div>
    </div>
  );
};
