import React from 'react';
import {DisplaySettings, MinistryGroup, ThemePalette} from '../types/roster';

interface MinistryGroupCardProps {
  group: MinistryGroup;
  index: number;
  theme: ThemePalette;
  accent: string;
  settings: DisplaySettings;
  isSpotlight?: boolean;
  startRoleIndex?: number;
  hideGroupNumber?: boolean;
}

export const MinistryGroupCard: React.FC<MinistryGroupCardProps> = ({
  group,
  index,
  theme,
  accent,
  settings,
  isSpotlight = false,
  startRoleIndex = 0,
  hideGroupNumber = false,
}) => {
  const titleFontClass = settings.fontStyle === 'serif' ? 'font-display-serif' : 'font-display-sans';
  const scale = settings.fontScale * (isSpotlight ? 1.15 : 1);

  const radius =
    settings.cardCorner === 'sharp' ? '0px' : settings.cardCorner === 'rounded' ? '16px' : '8px';

  const cardPadding =
    settings.density === 'compact'
      ? 'p-4 md:p-5'
      : settings.density === 'spacious'
        ? 'p-6 md:p-8'
        : 'p-5 md:p-6';

  const rowPaddingY =
    settings.density === 'compact'
      ? 'py-2'
      : settings.density === 'spacious'
        ? 'py-3.5'
        : 'py-2.5';

  const surfaceStyle: React.CSSProperties =
    settings.cardSurfaceStyle === 'minimal'
      ? {
          backgroundColor: 'transparent',
          borderTop: `1px solid ${theme.border}`,
          borderRadius: 0,
        }
      : settings.cardSurfaceStyle === 'elevated'
        ? {
            backgroundColor: settings.useBackdropImage
              ? `rgba(${theme.scrimBase}, 0.84)`
              : theme.surface,
            borderRadius: radius,
            boxShadow: theme.isDark
              ? '0 10px 30px -12px rgba(0, 0, 0, 0.55)'
              : '0 8px 26px -12px rgba(15, 23, 42, 0.14)',
          }
        : {
            backgroundColor: settings.useBackdropImage
              ? `rgba(${theme.scrimBase}, 0.82)`
              : theme.surface,
            border: `1px solid ${theme.border}`,
            borderRadius: radius,
          };

  const formattedIndex = String(index + 1).padStart(2, '0');
  const numFontSize = `clamp(${(0.76 * scale).toFixed(2)}rem, ${(0.95 * scale).toFixed(2)}vw, ${(1.0 * scale).toFixed(2)}rem)`;
  const roleFontSize = `clamp(${(0.88 * scale).toFixed(2)}rem, ${(1.18 * scale).toFixed(2)}vw, ${(1.22 * scale).toFixed(2)}rem)`;
  const staffFontSize = `clamp(${(0.88 * scale).toFixed(2)}rem, ${(1.18 * scale).toFixed(2)}vw, ${(1.25 * scale).toFixed(2)}rem)`;

  return (
    <article
      className={`flex flex-col ${cardPadding} transition-colors min-w-0`}
      style={surfaceStyle}
    >
      {/* Group header */}
      <div
        className="flex items-baseline justify-between gap-4 pb-3 whitespace-nowrap"
        style={{borderBottom: `1px solid ${theme.border}`}}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2.5 min-w-0">
            {!hideGroupNumber && (
              <span
                className="tabular-nums font-medium shrink-0 whitespace-nowrap"
                style={{color: accent, fontSize: numFontSize}}
              >
                {formattedIndex}.
              </span>
            )}
            <h2
              className={`${titleFontClass} font-semibold tracking-wide whitespace-nowrap truncate`}
              style={{
                color: theme.textPrimary,
                fontSize: `clamp(${(1.05 * scale).toFixed(2)}rem, ${(1.4 * scale).toFixed(2)}vw, ${(1.45 * scale).toFixed(2)}rem)`,
              }}
            >
              {group.name}
            </h2>
          </div>
          {settings.showGroupSubtitle && group.subtitle && (
            <p
              className="mt-1 whitespace-nowrap truncate"
              style={{
                color: theme.textMuted,
                fontSize: numFontSize,
              }}
            >
              {group.subtitle}
            </p>
          )}
        </div>
        <span
          className="tabular-nums shrink-0 whitespace-nowrap"
          style={{
            color: theme.textMuted,
            fontSize: numFontSize,
          }}
        >
          {group.roles.length} 岗
        </span>
      </div>

      {/* Column hint */}
      <div
        className="flex items-center justify-between gap-4 py-2 text-xs whitespace-nowrap"
        style={{borderBottom: `1px solid ${theme.border}`, color: theme.textMuted}}
      >
        <span className="shrink-0">岗位名称</span>
        <span className="shrink-0">服事人员</span>
      </div>

      {/* Strictly horizontal role rows: 序号 + 岗位名称  |  服事人员 */}
      <div className="flex flex-col flex-1 divide-y" style={{borderColor: theme.border}}>
        {group.roles.map((role, roleIdx) => {
          const displayNum = String(startRoleIndex + roleIdx + 1).padStart(2, '0');
          const staffText = [
            role.leader.trim(),
            ...role.members.map((m) => m.trim()).filter(Boolean),
          ]
            .filter(Boolean)
            .join('、');

          return (
            <div
              key={role.id}
              className={`${rowPaddingY} flex items-center justify-between gap-4 flex-nowrap min-w-0`}
              style={{borderColor: theme.border}}
            >
              <div className="flex items-baseline gap-2.5 shrink-0 whitespace-nowrap">
                <span
                  className="tabular-nums font-medium shrink-0"
                  style={{color: accent, fontSize: numFontSize}}
                >
                  {displayNum}
                </span>
                <span
                  className="font-semibold whitespace-nowrap"
                  style={{color: theme.textPrimary, fontSize: roleFontSize}}
                >
                  {role.title}
                </span>
              </div>

              <div
                className="text-right font-medium whitespace-nowrap truncate min-w-0"
                style={{
                  color: staffText ? theme.textPrimary : theme.textMuted,
                  fontSize: staffFontSize,
                }}
              >
                {staffText || '—'}
              </div>
            </div>
          );
        })}
      </div>
    </article>
  );
};
