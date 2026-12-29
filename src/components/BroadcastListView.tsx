import React from 'react';
import {DisplaySettings, MinistryGroup, ThemePalette} from '../types/roster';

interface BroadcastListProps {
  groups: MinistryGroup[];
  theme: ThemePalette;
  accent: string;
  settings: DisplaySettings;
}

interface BroadcastListHeaderProps extends BroadcastListProps {
  groupTabs?: {
    groups: MinistryGroup[];
    activeIndex: number;
    onSelect: (index: number) => void;
    progressRef?: React.RefObject<HTMLSpanElement | null>;
    showProgress?: boolean;
  };
}

interface BroadcastListViewProps extends BroadcastListProps {
  hideHeader?: boolean;
}

function useListMetrics(groups: MinistryGroup[], settings: DisplaySettings) {
  const titleFontClass = settings.fontStyle === 'serif' ? 'font-display-serif' : 'font-display-sans';
  const scale = settings.fontScale;
  const isSplit = groups.length >= 2;

  const gridClass = isSplit
    ? 'grid grid-cols-2 gap-4 sm:gap-6 md:gap-8 lg:gap-10 xl:gap-12 items-start w-full'
    : 'flex flex-col gap-10 w-full';

  const rowPadY =
    settings.density === 'compact'
      ? 'py-2.5'
      : settings.density === 'spacious'
        ? 'py-4.5'
        : 'py-3';

  const numFontSize = isSplit
    ? `clamp(${(0.68 * scale).toFixed(2)}rem, ${(0.92 * scale).toFixed(2)}vw, ${(1.08 * scale).toFixed(2)}rem)`
    : `clamp(${(0.78 * scale).toFixed(2)}rem, ${(1.15 * scale).toFixed(2)}vw, ${(1.2 * scale).toFixed(2)}rem)`;
  const roleFontSize = isSplit
    ? `clamp(${(0.94 * scale).toFixed(2)}rem, ${(1.38 * scale).toFixed(2)}vw, ${(1.65 * scale).toFixed(2)}rem)`
    : `clamp(${(1.12 * scale).toFixed(2)}rem, ${(1.84 * scale).toFixed(2)}vw, ${(2.0 * scale).toFixed(2)}rem)`;
  const staffFontSize = isSplit
    ? `clamp(${(0.94 * scale).toFixed(2)}rem, ${(1.38 * scale).toFixed(2)}vw, ${(1.65 * scale).toFixed(2)}rem)`
    : `clamp(${(1.12 * scale).toFixed(2)}rem, ${(1.84 * scale).toFixed(2)}vw, ${(2.0 * scale).toFixed(2)}rem)`;
  const headFontSize = isSplit
    ? `clamp(${(0.66 * scale).toFixed(2)}rem, ${(0.88 * scale).toFixed(2)}vw, ${(0.98 * scale).toFixed(2)}rem)`
    : `clamp(${(0.75 * scale).toFixed(2)}rem, ${(1.05 * scale).toFixed(2)}vw, ${(1.1 * scale).toFixed(2)}rem)`;

  const colWidths = {
    num: isSplit ? 'w-[12%] sm:w-[10%] lg:w-[8%]' : 'w-[12%] sm:w-[9%] lg:w-[7%]',
    role: isSplit ? 'w-[31%] sm:w-[27%] lg:w-[24%]' : 'w-[28%] sm:w-[24%] lg:w-[22%]',
    staff: isSplit ? 'w-[57%] sm:w-[63%] lg:w-[68%]' : 'w-[60%] sm:w-[67%] lg:w-[71%]',
  };

  return {
    titleFontClass,
    scale,
    isSplit,
    gridClass,
    rowPadY,
    numFontSize,
    roleFontSize,
    staffFontSize,
    headFontSize,
    colWidths,
  };
}

/** Pinned category titles & table column headers rendered above the scroll viewport */
export const BroadcastListHeader: React.FC<BroadcastListHeaderProps> = ({
  groups,
  theme,
  accent,
  settings,
  groupTabs,
}) => {
  const {titleFontClass, scale, gridClass, headFontSize, colWidths} = useListMetrics(
    groups,
    settings
  );

  return (
    <div
      className="relative z-20 shrink-0 px-3 sm:px-6 md:px-8 lg:px-12 pt-2 md:pt-2"
      style={{
        backgroundColor: settings.useBackdropImage
          ? `rgba(${theme.scrimBase}, 0.78)`
          : theme.bg,
        backdropFilter: settings.useBackdropImage ? 'blur(8px)' : 'none',
      }}
    >
      <div className="max-w-[1920px] mx-auto">
        <div className={gridClass}>
          {groups.map((group, groupIdx) => (
            <div key={group.id} className="w-full min-w-0">
              {/* Category header (or compact interactive tabs on portrait phone rotation) */}
              {groupTabs ? (
                <div
                  className="flex items-stretch gap-3 overflow-x-auto no-scrollbar whitespace-nowrap"
                  style={{borderBottom: `1px solid ${theme.border}`}}
                  role="tablist"
                  aria-label="事工组别切换"
                >
                  {groupTabs.groups.map((tabGroup, idx) => {
                    const isActive = idx === groupTabs.activeIndex;
                    return (
                      <button
                        key={tabGroup.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => groupTabs.onSelect(idx)}
                        className="relative flex-1 min-w-0 pb-1.5 pt-0.5 flex items-baseline justify-center gap-1.5 cursor-pointer transition-opacity duration-300 whitespace-nowrap"
                        style={{opacity: isActive ? 1 : 0.52}}
                      >
                        <span
                          className="tabular-nums font-medium shrink-0 transition-colors duration-300"
                          style={{
                            color: isActive ? accent : theme.textMuted,
                            fontSize: `clamp(${(0.76 * scale).toFixed(2)}rem, ${(1.0 * scale).toFixed(2)}vw, ${(1.05 * scale).toFixed(2)}rem)`,
                          }}
                        >
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <span
                          className={`${titleFontClass} font-bold tracking-wide whitespace-nowrap truncate transition-colors duration-300`}
                          style={{
                            color: isActive ? theme.textPrimary : theme.textSecondary,
                            fontSize: `clamp(${(0.95 * scale).toFixed(2)}rem, ${(1.45 * scale).toFixed(2)}vw, ${(1.35 * scale).toFixed(2)}rem)`,
                          }}
                        >
                          {tabGroup.name}
                        </span>
                        {isActive && (
                          <span
                            className="absolute left-0 right-0 bottom-0 h-[2px] rounded-full overflow-hidden"
                            style={{backgroundColor: theme.border}}
                            aria-hidden="true"
                          >
                            <span
                              ref={groupTabs.progressRef}
                              className="block h-full w-full"
                              style={{
                                backgroundColor: accent,
                                transformOrigin: 'left center',
                                transform: groupTabs.showProgress ? 'scaleX(0)' : 'scaleX(1)',
                                willChange: 'transform',
                              }}
                            />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div
                  className="flex items-baseline justify-between gap-2 pb-1.5 mb-0 whitespace-nowrap"
                  style={{borderBottom: `1px solid ${accent}`}}
                >
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span
                      className="tabular-nums font-medium shrink-0"
                      style={{
                        color: accent,
                        fontSize: `clamp(${(0.78 * scale).toFixed(2)}rem, ${(1.1 * scale).toFixed(2)}vw, ${(1.15 * scale).toFixed(2)}rem)`,
                      }}
                    >
                      {String(groupIdx + 1).padStart(2, '0')}.
                    </span>
                    <h2
                      className={`${titleFontClass} font-bold tracking-wide whitespace-nowrap truncate`}
                      style={{
                        color: theme.textPrimary,
                        fontSize: `clamp(${(0.9 * scale).toFixed(2)}rem, ${(1.55 * scale).toFixed(2)}vw, ${(1.7 * scale).toFixed(2)}rem)`,
                      }}
                    >
                      {group.name}
                    </h2>
                    {settings.showGroupSubtitle && group.subtitle && (
                      <span
                        className="hidden xl:inline ml-1 whitespace-nowrap truncate"
                        style={{color: theme.textMuted, fontSize: headFontSize}}
                      >
                        {group.subtitle}
                      </span>
                    )}
                  </div>
                  <span
                    className="hidden sm:inline tabular-nums shrink-0 whitespace-nowrap"
                    style={{color: theme.textMuted, fontSize: headFontSize}}
                  >
                    共 {group.roles.length} 项岗位
                  </span>
                </div>
              )}

              {/* Pinned 3-column header matching table-fixed widths below */}
              <table className="w-full table-fixed border-collapse text-left">
                <thead>
                  <tr
                    style={{
                      borderBottom: `1px solid ${theme.border}`,
                      color: theme.textMuted,
                      fontSize: headFontSize,
                    }}
                  >
                    <th className={`py-1.5 pr-1 font-normal whitespace-nowrap ${colWidths.num}`}>
                      序号
                    </th>
                    <th className={`py-1.5 pl-1 pr-1 font-normal whitespace-nowrap ${colWidths.role}`}>
                      岗位名称
                    </th>
                    <th className={`py-1.5 pl-1 font-normal whitespace-nowrap ${colWidths.staff}`}>
                      服事人员
                    </th>
                  </tr>
                </thead>
              </table>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const BroadcastListView: React.FC<BroadcastListViewProps> = ({
  groups,
  theme,
  accent,
  settings,
  hideHeader = false,
}) => {
  const {
    titleFontClass,
    scale,
    gridClass,
    rowPadY,
    numFontSize,
    roleFontSize,
    staffFontSize,
    headFontSize,
    colWidths,
  } = useListMetrics(groups, settings);

  return (
    <div className={gridClass}>
      {groups.map((group, groupIdx) => (
        <section key={group.id} className="w-full min-w-0">
          {!hideHeader && (
            <div
              className="flex items-baseline justify-between gap-2 pb-1.5 mb-0 whitespace-nowrap"
              style={{borderBottom: `1px solid ${accent}`}}
            >
              <div className="flex items-baseline gap-2 min-w-0">
                <span
                  className="tabular-nums font-medium shrink-0"
                  style={{
                    color: accent,
                    fontSize: `clamp(${(0.78 * scale).toFixed(2)}rem, ${(1.1 * scale).toFixed(2)}vw, ${(1.15 * scale).toFixed(2)}rem)`,
                  }}
                >
                  {String(groupIdx + 1).padStart(2, '0')}.
                </span>
                <h2
                  className={`${titleFontClass} font-bold tracking-wide whitespace-nowrap truncate`}
                  style={{
                    color: theme.textPrimary,
                    fontSize: `clamp(${(0.9 * scale).toFixed(2)}rem, ${(1.55 * scale).toFixed(2)}vw, ${(1.7 * scale).toFixed(2)}rem)`,
                  }}
                >
                  {group.name}
                </h2>
                {settings.showGroupSubtitle && group.subtitle && (
                  <span
                    className="hidden xl:inline ml-1 whitespace-nowrap truncate"
                    style={{color: theme.textMuted, fontSize: headFontSize}}
                  >
                    {group.subtitle}
                  </span>
                )}
              </div>
              <span
                className="hidden sm:inline tabular-nums shrink-0 whitespace-nowrap"
                style={{color: theme.textMuted, fontSize: headFontSize}}
              >
                共 {group.roles.length} 项岗位
              </span>
            </div>
          )}

          {/* Strictly horizontal 3-column table: 序号 | 岗位名称 | 服事人员 */}
          <div className="w-full">
            <table className="w-full table-fixed border-collapse text-left">
              {!hideHeader ? (
                <thead>
                  <tr
                    style={{
                      borderBottom: `1px solid ${theme.border}`,
                      color: theme.textMuted,
                      fontSize: headFontSize,
                    }}
                  >
                    <th className={`py-1.5 pr-1 font-normal whitespace-nowrap ${colWidths.num}`}>
                      序号
                    </th>
                    <th className={`py-1.5 pl-1 pr-1 font-normal whitespace-nowrap ${colWidths.role}`}>
                      岗位名称
                    </th>
                    <th className={`py-1.5 pl-1 font-normal whitespace-nowrap ${colWidths.staff}`}>
                      服事人员
                    </th>
                  </tr>
                </thead>
              ) : (
                <colgroup>
                  <col className={colWidths.num} />
                  <col className={colWidths.role} />
                  <col className={colWidths.staff} />
                </colgroup>
              )}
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
                        className={`${rowPadY} pr-1 tabular-nums whitespace-nowrap align-middle`}
                        style={{color: accent, fontSize: numFontSize, fontWeight: 500}}
                      >
                        {String(roleIdx + 1).padStart(2, '0')}
                      </td>
                      <td
                        className={`${rowPadY} pl-1 pr-1 font-semibold whitespace-nowrap truncate align-middle`}
                        style={{color: theme.textPrimary, fontSize: roleFontSize}}
                      >
                        {role.title}
                      </td>
                      <td
                        className={`${rowPadY} pl-1 font-medium whitespace-pre truncate align-middle`}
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
