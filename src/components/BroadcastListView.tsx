import React from 'react';
import {DisplaySettings, MinistryGroup, ThemePalette} from '../types/roster';

interface BroadcastListViewProps {
  groups: MinistryGroup[];
  theme: ThemePalette;
  accent: string;
  settings: DisplaySettings;
}

export const BroadcastListView: React.FC<BroadcastListViewProps> = ({
  groups,
  theme,
  accent,
  settings,
}) => {
  const titleFontClass = settings.fontStyle === 'serif' ? 'font-display-serif' : 'font-display-sans';
  const scale = settings.fontScale;

  const rowPadY =
    settings.density === 'compact'
      ? 'py-2.5'
      : settings.density === 'spacious'
        ? 'py-5'
        : 'py-3.5';

  // Fluid screen-adaptive sizes so every row fits strictly horizontally on any display
  const numFontSize = `clamp(${(0.78 * scale).toFixed(2)}rem, ${(1.15 * scale).toFixed(2)}vw, ${(1.2 * scale).toFixed(2)}rem)`;
  const roleFontSize = `clamp(${(0.92 * scale).toFixed(2)}rem, ${(1.55 * scale).toFixed(2)}vw, ${(1.65 * scale).toFixed(2)}rem)`;
  const staffFontSize = `clamp(${(0.92 * scale).toFixed(2)}rem, ${(1.55 * scale).toFixed(2)}vw, ${(1.65 * scale).toFixed(2)}rem)`;
  const headFontSize = `clamp(${(0.75 * scale).toFixed(2)}rem, ${(1.05 * scale).toFixed(2)}vw, ${(1.1 * scale).toFixed(2)}rem)`;

  return (
    <div className="flex flex-col gap-10 w-full">
      {groups.map((group, groupIdx) => (
        <section key={group.id} className="w-full">
          {/* Section header */}
          <div
            className="flex items-baseline justify-between gap-4 pb-3 mb-1 whitespace-nowrap"
            style={{borderBottom: `1px solid ${accent}`}}
          >
            <div className="flex items-baseline gap-3 min-w-0">
              <span
                className="tabular-nums font-medium shrink-0"
                style={{color: accent, fontSize: `clamp(${(0.85 * scale).toFixed(2)}rem, ${(1.2 * scale).toFixed(2)}vw, ${(1.2 * scale).toFixed(2)}rem)`}}
              >
                {String(groupIdx + 1).padStart(2, '0')}.
              </span>
              <h2
                className={`${titleFontClass} font-semibold tracking-wide whitespace-nowrap truncate`}
                style={{
                  color: theme.textPrimary,
                  fontSize: `clamp(${(1.15 * scale).toFixed(2)}rem, ${(1.85 * scale).toFixed(2)}vw, ${(1.9 * scale).toFixed(2)}rem)`,
                }}
              >
                {group.name}
              </h2>
              {settings.showGroupSubtitle && group.subtitle && (
                <span
                  className="hidden sm:inline ml-2 whitespace-nowrap truncate"
                  style={{color: theme.textMuted, fontSize: headFontSize}}
                >
                  {group.subtitle}
                </span>
              )}
            </div>
            <span
              className="tabular-nums shrink-0 whitespace-nowrap"
              style={{color: theme.textMuted, fontSize: headFontSize}}
            >
              共 {group.roles.length} 项岗位
            </span>
          </div>

          {/* Strictly horizontal 3-column table: 序号 | 岗位名称 | 服事人员 */}
          <div className="w-full">
            <table className="w-full table-fixed border-collapse text-left">
              <thead>
                <tr
                  style={{
                    borderBottom: `1px solid ${theme.border}`,
                    color: theme.textMuted,
                    fontSize: headFontSize,
                  }}
                >
                  <th className="py-3 pr-2 sm:pr-4 font-normal w-[14%] sm:w-[10%] whitespace-nowrap">
                    序号
                  </th>
                  <th className="py-3 px-2 sm:px-4 font-normal w-[36%] sm:w-[32%] whitespace-nowrap">
                    岗位名称
                  </th>
                  <th className="py-3 pl-2 sm:pl-4 font-normal w-[50%] sm:w-[58%] whitespace-nowrap">
                    服事人员
                  </th>
                </tr>
              </thead>
              <tbody>
                {group.roles.map((role, roleIdx) => {
                  const staffText = [
                    role.leader.trim(),
                    ...role.members.map((m) => m.trim()).filter(Boolean),
                  ]
                    .filter(Boolean)
                    .join('、');

                  return (
                    <tr
                      key={role.id}
                      style={{
                        borderBottom: `1px solid ${theme.border}`,
                        backgroundColor: settings.useBackdropImage
                          ? `rgba(${theme.scrimBase}, 0.56)`
                          : 'transparent',
                      }}
                    >
                      <td
                        className={`${rowPadY} pr-2 sm:pr-4 tabular-nums whitespace-nowrap align-middle`}
                        style={{color: accent, fontSize: numFontSize, fontWeight: 500}}
                      >
                        {String(roleIdx + 1).padStart(2, '0')}
                      </td>
                      <td
                        className={`${rowPadY} px-2 sm:px-4 font-semibold whitespace-nowrap truncate align-middle`}
                        style={{color: theme.textPrimary, fontSize: roleFontSize}}
                      >
                        {role.title}
                      </td>
                      <td
                        className={`${rowPadY} pl-2 sm:pl-4 font-medium whitespace-nowrap truncate align-middle`}
                        style={{
                          color: staffText ? theme.textPrimary : theme.textMuted,
                          fontSize: staffFontSize,
                        }}
                      >
                        {staffText || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
};
