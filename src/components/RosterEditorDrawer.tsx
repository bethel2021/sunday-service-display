import React, {useEffect, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  CalendarPlus,
  Check,
  Cloud,
  CloudOff,
  Copy,
  Download,
  FileSpreadsheet,
  ImageUp,
  Lock,
  LogIn,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AppState,
  ChurchProfile,
  DisplaySettings,
  MinistryGroup,
  MinistryRole,
  ServiceSession,
  ThemePalette,
} from '../types/roster';
import {
  type AuthErrorDetails,
  formatAuthErrorMessage,
  grantAdminAccess,
} from '../firebase';
import {
  createId,
  exportSessionAsCsv,
  exportStateAsJson,
  sanitizeImportedAppState,
} from '../utils/storage';
import type {ParsedRosterColumn} from '../data/presets';
import {RosterImageImportModal} from './RosterImageImportModal';

import {
  AUTO_SWITCH_LEAD_DAYS,
  formatChineseDateLabel,
  formatCompactChipLabel,
  getAllowedGenerationMonths,
  getDefaultTargetMonthISO,
  getSessionScheduleStatus,
  groupSessionsByMonth,
  parseLocalDateISO,
} from '../utils/schedule';

interface RosterEditorDrawerProps {
  open: boolean;
  onClose: () => void;
  state: AppState;
  activeSession: ServiceSession;
  autoSwitchSessionId: string | null;
  autoSwitchSummary: string;
  nowDateKey: string;
  onUpdateProfile: (profile: Partial<ChurchProfile>) => void;
  onSelectSession: (id: string) => void;
  onUpdateSession: (sessionId: string, updater: (s: ServiceSession) => ServiceSession) => void;
  onAddSession: (name: string) => void;
  onDuplicateSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onToggleAutoSwitch: (enabled: boolean) => void;
  onUpdateSettings: (partial: Partial<DisplaySettings>) => void;
  onGenerateMonthSessions: (
    monthISO: string,
    keepStaffNames: boolean
  ) => {created: number; skipped: number; capped: boolean; notAllowed?: boolean};
  onImportState: (nextState: AppState) => void;
  onImportParsedColumns: (
    columns: ParsedRosterColumn[],
    mode: 'by-date' | 'replace-current',
    targetSessionId: string,
    meta?: {churchName?: string; scripture?: string; scriptureRef?: string}
  ) => {created: number; updated: number; capped: boolean};
  theme: ThemePalette;
  accent: string;
  roomId: string;
  authUser: User | null;
  isAdmin: boolean;
  isOwnerAdmin: boolean;
  syncStatus: 'connecting' | 'synced' | 'saving' | 'offline' | 'error';
  syncError: string | null;
  lastSyncedAt: number | null;
  hasUnsyncedChanges: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onForceSync: () => Promise<void>;
  onDiscardUnsynced: () => void;
}

type EditorTab = 'roster' | 'header' | 'data';

export const RosterEditorDrawer: React.FC<RosterEditorDrawerProps> = ({
  open,
  onClose,
  state,
  activeSession,
  autoSwitchSessionId,
  autoSwitchSummary,
  nowDateKey,
  onUpdateProfile,
  onSelectSession,
  onUpdateSession,
  onAddSession,
  onDuplicateSession,
  onDeleteSession,
  onToggleAutoSwitch,
  onUpdateSettings,
  onGenerateMonthSessions,
  onImportState,
  onImportParsedColumns,
  theme,
  accent,
  roomId,
  authUser,
  isAdmin,
  isOwnerAdmin,
  syncStatus,
  syncError,
  lastSyncedAt,
  hasUnsyncedChanges,
  onSignIn,
  onSignOut,
  onForceSync,
  onDiscardUnsynced,
}) => {
  const [activeTab, setActiveTab] = useState<EditorTab>('header');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedGroupId, setExpandedGroupId] = useState<string>(
    activeSession.groups[0]?.id || ''
  );
  const [newGroupName, setNewGroupName] = useState('');
  const [newAnnouncement, setNewAnnouncement] = useState('');
  const [newSessionName, setNewSessionName] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<AuthErrorDetails | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [adminUidInput, setAdminUidInput] = useState('');
  const [adminNameInput, setAdminNameInput] = useState('');
  const [showMonthPlanner, setShowMonthPlanner] = useState(false);
  const [targetMonth, setTargetMonth] = useState(() =>
    getDefaultTargetMonthISO(state.sessions, parseLocalDateISO(nowDateKey) || new Date())
  );
  const [keepStaffOnGenerate, setKeepStaffOnGenerate] = useState(true);
  const [showImageImport, setShowImageImport] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const todayDate = parseLocalDateISO(nowDateKey) || new Date();
  const allowedMonths = getAllowedGenerationMonths(todayDate);
  const safeTargetMonth = allowedMonths.some((m) => m.monthISO === targetMonth)
    ? targetMonth
    : allowedMonths[0].monthISO;
  const existingServiceDates = new Set(state.sessions.map((s) => s.serviceDate).filter(Boolean));
  const sessionMonthGroups = groupSessionsByMonth(state.sessions);
  const activeSessionDate = parseLocalDateISO(activeSession.serviceDate);
  const activeMonthKey = activeSessionDate
    ? `${activeSessionDate.getFullYear()}-${String(activeSessionDate.getMonth() + 1).padStart(2, '0')}`
    : 'unscheduled';
  const activeMonthGroup =
    sessionMonthGroups.find((mg) => mg.monthKey === activeMonthKey) || sessionMonthGroups[0];

  const handleSelectMonth = (monthKey: string) => {
    const targetGroup = sessionMonthGroups.find((mg) => mg.monthKey === monthKey);
    if (!targetGroup || targetGroup.sessions.length === 0) return;
    if (targetGroup.sessions.some((s) => s.id === activeSession.id)) return;
    const preferred =
      targetGroup.sessions.find((s) => s.id === autoSwitchSessionId) ||
      targetGroup.sessions[0];
    onSelectSession(preferred.id);
    setExpandedGroupId(preferred.groups[0]?.id || '');
  };

  const panelBg = theme.isDark ? '#121A2A' : '#FFFFFF';
  const subtleBg = theme.isDark ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.04)';
  const inputBg = theme.isDark ? 'rgba(15,23,42,0.65)' : '#F8FAFC';

  const inputStyle: React.CSSProperties = {
    backgroundColor: inputBg,
    color: theme.textPrimary,
    border: `1px solid ${theme.border}`,
  };

  const canEdit = Boolean(authUser && isAdmin);

  const showToast = (msg: string) => {
    setFeedback(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
      toastTimerRef.current = null;
    }, 2600);
  };

  const mutateGroups = (fn: (groups: MinistryGroup[]) => MinistryGroup[]) => {
    if (!canEdit) return;
    onUpdateSession(activeSession.id, (s) => ({
      ...s,
      groups: fn(s.groups),
    }));
  };

  const handleAddGroup = () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    const id = createId('g');
    mutateGroups((groups) => [
      ...groups,
      {
        id,
        name: trimmed,
        subtitle: '',
        roles: [
          {
            id: createId('r'),
            title: '组长 / 协调',
            leader: '',
            members: [],
            note: '',
            status: 'needed',
          },
        ],
      },
    ]);
    setExpandedGroupId(id);
    setNewGroupName('');
    showToast(`已新增事工组：${trimmed}`);
  };

  const handleMoveGroup = (index: number, dir: -1 | 1) => {
    mutateGroups((groups) => {
      const target = index + dir;
      if (target < 0 || target >= groups.length) return groups;
      const copy = [...groups];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  };

  const handleDeleteGroup = (groupId: string) => {
    mutateGroups((groups) => groups.filter((g) => g.id !== groupId));
    showToast('已删除该事工组');
  };

  const handleAddRole = (groupId: string) => {
    mutateGroups((groups) =>
      groups.map((g) => {
        if (g.id !== groupId) return g;
        return {
          ...g,
          roles: [
            ...g.roles,
            {
              id: createId('r'),
              title: '新岗位',
              leader: '',
              members: [],
              note: '',
              status: 'needed',
            },
          ],
        };
      })
    );
  };

  const handleUpdateRole = (
    groupId: string,
    roleId: string,
    patch: Partial<MinistryRole>
  ) => {
    mutateGroups((groups) =>
      groups.map((g) => {
        if (g.id !== groupId) return g;
        return {
          ...g,
          roles: g.roles.map((r) => (r.id === roleId ? {...r, ...patch} : r)),
        };
      })
    );
  };

  const handleMoveRole = (groupId: string, roleIdx: number, dir: -1 | 1) => {
    mutateGroups((groups) =>
      groups.map((g) => {
        if (g.id !== groupId) return g;
        const target = roleIdx + dir;
        if (target < 0 || target >= g.roles.length) return g;
        const copy = [...g.roles];
        [copy[roleIdx], copy[target]] = [copy[target], copy[roleIdx]];
        return {...g, roles: copy};
      })
    );
  };

  const handleDeleteRole = (groupId: string, roleId: string) => {
    mutateGroups((groups) =>
      groups.map((g) => {
        if (g.id !== groupId) return g;
        return {...g, roles: g.roles.filter((r) => r.id !== roleId)};
      })
    );
  };

  const handleImportJson = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit) return;
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const sanitized = sanitizeImportedAppState(parsed);
        if (!sanitized) {
          showToast('文件格式无效，缺少有效场次数据');
          return;
        }
        onImportState(sanitized);
        showToast('已成功导入服事数据');
      } catch {
        showToast('无法解析 JSON 文件');
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleCopyProjectionLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('mode', 'screen');
    url.searchParams.set('room', roomId);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedLink(true);
      showToast('已复制大屏投放链接，可在任意电视或电脑浏览器打开');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showToast('当前环境不支持自动复制，请手动复制地址栏链接');
    }
  };

  const handleCopyUid = async () => {
    if (!authUser) return;
    try {
      await navigator.clipboard.writeText(authUser.uid);
      setCopiedUid(true);
      showToast('已复制您的用户 UID');
      setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      showToast('无法自动复制，请手动选中复制');
    }
  };

  const handleSignInClick = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await onSignIn();
      setAuthError(null);
      showToast('登录成功，编辑完成后请点击「立即同步」上传云端');
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCopyHostname = async (hostname: string) => {
    try {
      await navigator.clipboard.writeText(hostname);
      setCopiedDomain(true);
      showToast(`已复制域名：${hostname}`);
      setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      showToast('请手动复制上方域名');
    }
  };

  const handleGrantAdmin = async () => {
    if (!authUser || !isOwnerAdmin) return;
    if (!adminUidInput.trim()) {
      showToast('请输入授权同工的用户 UID');
      return;
    }
    try {
      await grantAdminAccess(adminUidInput, adminNameInput, authUser);
      setAdminUidInput('');
      setAdminNameInput('');
      showToast('已成功授予该同工云端编辑权限');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '授权失败，请核对 UID 格式');
    }
  };

  const formatSyncTime = (ms: number | null) => {
    if (!ms) return '';
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  };

  const lowerQuery = searchTerm.trim().toLowerCase();

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end overflow-hidden overscroll-none"
      onWheel={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
    >
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px] touch-none"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className="relative z-10 w-full max-w-[560px] h-full flex flex-col shadow-2xl overflow-hidden overscroll-none select-none"
        style={{
          backgroundColor: panelBg,
          color: theme.textPrimary,
          borderLeft: `1px solid ${theme.border}`,
        }}
        aria-label="服事人员与场次管理"
      >
        {/* Header */}
        <div
          className="shrink-0 px-5 sm:px-6 py-3.5 sm:py-4 space-y-1.5"
          style={{borderBottom: `1px solid ${theme.border}`}}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold tracking-wide min-w-0">服事人员与内容管理</h2>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer shrink-0"
              style={{color: theme.textSecondary, backgroundColor: subtleBg}}
              aria-label="关闭编辑面板"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="text-xs leading-relaxed break-words" style={{color: theme.textMuted}}>
            {authUser && isAdmin ? (
              <>
                <span className="inline-block max-w-full break-all">
                  {isOwnerAdmin ? '唯一主管理员' : '授权协同同工'}
                  {authUser.email ? `（${authUser.email}）` : ''}
                </span>
                <span className="hidden sm:inline mx-1.5" aria-hidden="true">
                  ·
                </span>
                <span className="block sm:inline">改完点击「立即同步」推送至大屏</span>
              </>
            ) : (
              <span>登录管理员账号后编辑草稿，手动点击「立即同步」推送至大屏</span>
            )}
          </div>
        </div>

        {/* Cloud sync auth bar */}
        <div
          className="shrink-0 px-5 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: subtleBg,
            borderBottom: `1px solid ${theme.border}`,
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {syncStatus === 'error' || syncStatus === 'offline' ? (
              <CloudOff className="w-3.5 h-3.5 shrink-0" style={{color: theme.statusNeeded}} />
            ) : (
              <Cloud
                className="w-3.5 h-3.5 shrink-0"
                style={{
                  color:
                    authUser && isAdmin
                      ? hasUnsyncedChanges
                        ? accent
                        : theme.statusConfirmed
                      : accent,
                }}
              />
            )}
            <span
              className="truncate font-normal"
              style={{
                color:
                  authUser && isAdmin && hasUnsyncedChanges ? accent : theme.textSecondary,
                fontWeight: authUser && isAdmin && hasUnsyncedChanges ? 500 : 400,
              }}
            >
              {syncStatus === 'saving'
                ? '正在同步至云端…'
                : syncStatus === 'error'
                  ? syncError || '云端同步异常'
                  : authUser
                    ? isAdmin
                      ? hasUnsyncedChanges
                        ? '有未同步更改 · 请点击「立即同步」'
                        : `云端已同步${lastSyncedAt ? ` · ${formatSyncTime(lastSyncedAt)}` : ''}`
                      : '当前账号仅本地预览（无云端写入权限）'
                    : syncStatus === 'synced'
                      ? `正在实时接收云端大屏${lastSyncedAt ? ` · ${formatSyncTime(lastSyncedAt)}` : ''}`
                      : '正在连接云端…'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {authUser && isAdmin && hasUnsyncedChanges && (
              <button
                type="button"
                onClick={() => {
                  onDiscardUnsynced();
                  showToast('已放弃未同步更改，恢复云端版本');
                }}
                className="px-2 py-1 rounded text-xs cursor-pointer"
                style={{color: theme.textMuted}}
                title="放弃本地草稿并恢复云端版本"
              >
                放弃
              </button>
            )}
            {authUser && isAdmin && (
              <button
                type="button"
                disabled={syncStatus === 'saving'}
                onClick={async () => {
                  try {
                    await onForceSync();
                    showToast('已同步最新名单与设置到云端');
                  } catch {
                    showToast('同步失败，请稍后重试');
                  }
                }}
                className="px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer disabled:opacity-60 transition-colors"
                style={
                  hasUnsyncedChanges
                    ? {backgroundColor: accent, color: theme.accentTextOnFill}
                    : {
                        backgroundColor: panelBg,
                        color: theme.textPrimary,
                        border: `1px solid ${theme.border}`,
                      }
                }
              >
                <RefreshCw
                  className={`w-3 h-3 ${syncStatus === 'saving' ? 'animate-spin' : ''}`}
                />
                <span>立即同步</span>
              </button>
            )}

            {authUser ? (
              <button
                type="button"
                onClick={async () => {
                  await onSignOut();
                  showToast('已退出管理员账号');
                }}
                className="px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer"
                style={{color: theme.textMuted}}
              >
                <LogOut className="w-3 h-3" />
                <span>退出</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignInClick}
                className="px-3 py-1 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                style={{backgroundColor: accent, color: theme.accentTextOnFill}}
              >
                <LogIn className="w-3 h-3" />
                <span>{authBusy ? '登录中…' : '管理员登录'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Persistent login diagnostic notice (shown until dismissed or login succeeds) */}
        {authError && (
          <div
            className="shrink-0 px-6 py-3 text-xs leading-relaxed space-y-2"
            style={{
              backgroundColor: theme.isDark
                ? 'rgba(223, 130, 122, 0.14)'
                : 'rgba(159, 43, 36, 0.08)',
              borderBottom: `1px solid ${theme.border}`,
              color: theme.textPrimary,
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="font-medium" style={{color: theme.statusNeeded}}>
                无法完成管理员登录
              </div>
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="shrink-0 p-0.5 rounded cursor-pointer opacity-70 hover:opacity-100"
                aria-label="关闭提示"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p style={{color: theme.textSecondary}}>{authError.message}</p>
            {authError.isUnauthorizedDomain && authError.hostname && (
              <div className="flex items-center gap-2 pt-0.5">
                <code
                  className="px-2 py-1 rounded text-[11px] select-all truncate"
                  style={inputStyle}
                >
                  {authError.hostname}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyHostname(authError.hostname)}
                  className="px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                  style={{backgroundColor: accent, color: theme.accentTextOnFill}}
                >
                  {copiedDomain ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedDomain ? '已复制域名' : '复制域名'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Inline feedback toast */}
        {feedback && (
          <div
            className="shrink-0 px-6 py-2 text-xs font-medium"
            style={{backgroundColor: accent, color: theme.accentTextOnFill}}
          >
            {feedback}
          </div>
        )}

        {/* Prominent Year-Month & Sunday selector pinned above tabs */}
        {canEdit && sessionMonthGroups.length > 0 && (
          <div
            className="shrink-0 px-5 sm:px-6 py-3 space-y-2"
            style={{
              backgroundColor: theme.isDark
                ? 'rgba(255,255,255,0.03)'
                : 'rgba(15,23,42,0.025)',
              borderBottom: `1px solid ${theme.border}`,
            }}
          >
            <div
              className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
              role="tablist"
              aria-label="年份月份选择"
            >
              {sessionMonthGroups.map((mg) => {
                const isSelectedMonth = mg.monthKey === activeMonthGroup?.monthKey;
                const hasAutoCurrent =
                  state.settings.autoSwitchByDate !== false &&
                  mg.sessions.some((s) => s.id === autoSwitchSessionId);
                return (
                  <button
                    key={mg.monthKey}
                    type="button"
                    role="tab"
                    aria-selected={isSelectedMonth}
                    onClick={() => handleSelectMonth(mg.monthKey)}
                    className="px-3.5 py-2 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 transition-colors"
                    style={{
                      backgroundColor: isSelectedMonth ? accent : panelBg,
                      color: isSelectedMonth ? theme.accentTextOnFill : theme.textPrimary,
                      border: `1px solid ${isSelectedMonth ? accent : theme.border}`,
                    }}
                  >
                    {hasAutoCurrent && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: isSelectedMonth ? theme.accentTextOnFill : accent,
                        }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="tabular-nums">{mg.label}</span>
                    <span
                      className="text-[11px] font-normal tabular-nums"
                      style={{
                        color: isSelectedMonth ? theme.accentTextOnFill : theme.textMuted,
                        opacity: isSelectedMonth ? 0.85 : 1,
                      }}
                    >
                      {mg.sessions.length}周
                    </span>
                  </button>
                );
              })}
            </div>

            {activeMonthGroup && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span
                  className="text-[11px] shrink-0 mr-1"
                  style={{color: theme.textMuted}}
                >
                  场次
                </span>
                {activeMonthGroup.sessions.map((s) => {
                  const active = s.id === activeSession.id;
                  const isAutoCurrent =
                    state.settings.autoSwitchByDate !== false &&
                    s.id === autoSwitchSessionId;
                  const status = getSessionScheduleStatus(s, autoSwitchSessionId, todayDate);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onSelectSession(s.id);
                        setExpandedGroupId(s.groups[0]?.id || '');
                      }}
                      className="px-2.5 py-1 text-xs rounded-md whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 transition-colors tabular-nums"
                      style={{
                        backgroundColor: active
                          ? `color-mix(in srgb, ${accent} 16%, transparent)`
                          : 'transparent',
                        color: active ? (theme.isDark ? accent : theme.textPrimary) : theme.textSecondary,
                        border: `1px solid ${active ? accent : theme.border}`,
                        fontWeight: active ? 600 : 400,
                      }}
                      title={`${s.name}（${status.label}）`}
                    >
                      {isAutoCurrent && (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{backgroundColor: accent}}
                          aria-hidden="true"
                        />
                      )}
                      <span>{formatCompactChipLabel(s)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tabs */}
        <div
          className="shrink-0 px-6 pt-3 pb-3 flex gap-1"
          style={{borderBottom: `1px solid ${theme.border}`}}
        >
          {(
            [
              {id: 'header', label: '堂次与公告'},
              {id: 'roster', label: '事工与名单'},
              {id: 'data', label: '云端与投屏'},
            ] as {id: EditorTab; label: string}[]
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className="flex-1 py-2 text-sm font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1.5"
                style={{
                  backgroundColor: active ? accent : subtleBg,
                  color: active ? theme.accentTextOnFill : theme.textSecondary,
                }}
              >
                {!canEdit && <Lock className="w-3.5 h-3.5 opacity-80 shrink-0" />}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y roster-scroll px-5 sm:px-6 py-5 space-y-5">
          {!canEdit ? (
            <div className="min-h-[340px] flex flex-col items-center justify-center text-center px-4 py-10 space-y-4">
              <div
                className="w-12 h-12 rounded-full flex items-center justify-center"
                style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`, color: accent}}
              >
                <Lock className="w-5 h-5" />
              </div>

              {!authUser ? (
                <>
                  <div className="space-y-1.5 max-w-sm">
                    <h3 className="text-base font-semibold">需登录管理账号后才能修改</h3>
                    <p className="text-xs leading-relaxed" style={{color: theme.textSecondary}}>
                      「事工与名单」「堂次与公告」「云端与投屏」仅对授权管理员开放编辑。登录后可先编辑本地草稿，点击「立即同步」后再推送至所有终端大屏。
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handleSignInClick}
                    className="px-5 py-2.5 rounded-lg text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    style={{backgroundColor: accent, color: theme.accentTextOnFill}}
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{authBusy ? '登录中…' : '使用管理员账号登录'}</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="space-y-1.5 max-w-sm">
                    <h3 className="text-base font-semibold">当前账号无管理权限</h3>
                    <p className="text-xs leading-relaxed" style={{color: theme.textSecondary}}>
                      您当前登录的账号仅具有查看权限，无法修改「事工与名单」「堂次与公告」「云端与投屏」。请将下方 UID 发送给教会主管理员进行授权，或切换管理员账号登录。
                    </p>
                  </div>
                  <div className="w-full max-w-sm flex items-center gap-2 pt-1">
                    <code
                      className="flex-1 px-2.5 py-2 text-xs rounded truncate select-all text-left"
                      style={inputStyle}
                    >
                      {authUser.uid}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyUid}
                      className="px-3 py-2 text-xs font-medium rounded cursor-pointer whitespace-nowrap"
                      style={{
                        backgroundColor: subtleBg,
                        border: `1px solid ${theme.border}`,
                        color: theme.textPrimary,
                      }}
                    >
                      {copiedUid ? '已复制' : '复制 UID'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await onSignOut();
                      showToast('已退出当前账号');
                    }}
                    className="px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    style={{color: theme.textSecondary, border: `1px solid ${theme.border}`}}
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>切换账号</span>
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              {activeTab === 'roster' && (
            <>
              {/* Monthly schedule & 3-day auto-switch panel */}
              <div
                className="rounded-lg p-3 space-y-2.5"
                style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`}}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    <Calendar className="w-4 h-4 shrink-0" style={{color: accent}} />
                    <span className="text-xs font-medium whitespace-nowrap">
                      主日前 {AUTO_SWITCH_LEAD_DAYS} 天自动切换
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setShowImageImport(true)}
                      className="px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                      style={{
                        backgroundColor: 'transparent',
                        color: accent,
                        border: `1px solid ${accent}`,
                      }}
                    >
                      <ImageUp className="w-3.5 h-3.5" />
                      <span>上传排班表图片</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowMonthPlanner((v) => !v)}
                      className="px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                      style={{
                        backgroundColor: showMonthPlanner ? accent : 'transparent',
                        color: showMonthPlanner ? theme.accentTextOnFill : theme.textSecondary,
                        border: `1px solid ${showMonthPlanner ? accent : theme.border}`,
                      }}
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                      <span>生成整月主日</span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={state.settings.autoSwitchByDate !== false}
                      onClick={() => {
                        const next = !(state.settings.autoSwitchByDate !== false);
                        onToggleAutoSwitch(next);
                        showToast(
                          next
                            ? `已开启：主日前 ${AUTO_SWITCH_LEAD_DAYS} 天自动切换`
                            : '已切换为手动固定展示'
                        );
                      }}
                      className="relative w-9 h-5 rounded-full transition-colors cursor-pointer shrink-0"
                      style={{
                        backgroundColor:
                          state.settings.autoSwitchByDate !== false ? accent : theme.border,
                      }}
                      aria-label={`主日前${AUTO_SWITCH_LEAD_DAYS}天自动切换开关`}
                    >
                      <span
                        className="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all"
                        style={{
                          left: state.settings.autoSwitchByDate !== false ? '18px' : '2px',
                        }}
                      />
                    </button>
                  </div>
                </div>

                <p className="text-[11px] leading-relaxed" style={{color: theme.textMuted}}>
                  {autoSwitchSummary}
                </p>

                {showMonthPlanner && (
                  <div
                    className="pt-2.5 space-y-2.5"
                    style={{borderTop: `1px solid ${theme.border}`}}
                  >
                    <div className="space-y-2">
                      <p className="text-[11px]" style={{color: theme.textMuted}}>
                        仅限生成当前月与下个月的主日事工安排：
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {allowedMonths.map((opt) => {
                          const selected = opt.monthISO === safeTargetMonth;
                          const createdCount = opt.sundays.filter((iso) =>
                            existingServiceDates.has(iso)
                          ).length;
                          return (
                            <button
                              key={opt.monthISO}
                              type="button"
                              onClick={() => setTargetMonth(opt.monthISO)}
                              className="px-2.5 py-2 rounded-md text-left cursor-pointer transition-colors"
                              style={{
                                backgroundColor: selected ? accent : inputBg,
                                color: selected ? theme.accentTextOnFill : theme.textPrimary,
                                border: `1px solid ${selected ? accent : theme.border}`,
                              }}
                            >
                              <div className="flex items-center justify-between gap-1 text-xs font-medium">
                                <span className="tabular-nums">{opt.label}</span>
                                <span
                                  className="text-[10px]"
                                  style={{
                                    opacity: selected ? 0.9 : 0.7,
                                  }}
                                >
                                  {opt.tag}
                                </span>
                              </div>
                              <div
                                className="text-[10px] mt-0.5 tabular-nums"
                                style={{
                                  opacity: selected ? 0.9 : 0.65,
                                }}
                              >
                                已建 {createdCount}/{opt.sundays.length} 个主日
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const result = onGenerateMonthSessions(
                            safeTargetMonth,
                            keepStaffOnGenerate
                          );
                          if (result.notAllowed) {
                            showToast('仅限生成当前月与下个月的事工安排');
                            return;
                          }
                          if (result.created > 0) {
                            showToast(
                              result.capped
                                ? `已生成 ${result.created} 个主日（已达 12 个上限）`
                                : `已生成 ${result.created} 个主日排班${result.skipped > 0 ? `，跳过 ${result.skipped} 个已存在日期` : ''}`
                            );
                            setShowMonthPlanner(false);
                          } else if (result.capped) {
                            showToast('排班数量已达 12 个上限，请先删除过期主日');
                          } else {
                            showToast('所选月份的主日排班已全部存在');
                          }
                        }}
                        className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap"
                        style={{backgroundColor: accent, color: theme.accentTextOnFill}}
                      >
                        一键生成主日排班
                      </button>
                      <span className="text-[11px] tabular-nums" style={{color: theme.textMuted}}>
                        当前共 {state.sessions.length}/12 个场次
                      </span>
                    </div>
                    <label
                      className="flex items-center gap-2 text-[11px] cursor-pointer select-none"
                      style={{color: theme.textSecondary}}
                    >
                      <input
                        type="checkbox"
                        checked={keepStaffOnGenerate}
                        onChange={(e) => setKeepStaffOnGenerate(e.target.checked)}
                        className="accent-current"
                      />
                      <span>复制当前主日的岗位人员姓名（方便逐周微调）</span>
                    </label>
                  </div>
                )}
              </div>

              {/* Active Sunday details & search */}
              <div className="space-y-3">
                {/* Quick schedule date & sermon fields for currently selected Sunday */}
                <div
                  className="rounded-lg p-2.5 space-y-2"
                  style={{border: `1px solid ${theme.border}`}}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-medium" style={{color: theme.textSecondary}}>
                      正在编辑：{activeSession.name}
                    </span>
                    <div className="flex items-center gap-2">
                      {(() => {
                        const st = getSessionScheduleStatus(
                          activeSession,
                          autoSwitchSessionId,
                          todayDate
                        );
                        return (
                          <span
                            className="text-[11px]"
                            style={{
                              color:
                                st.tone === 'active'
                                  ? accent
                                  : st.tone === 'past'
                                    ? theme.textMuted
                                    : theme.textSecondary,
                            }}
                          >
                            {st.label}
                          </span>
                        );
                      })()}
                      {state.sessions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteSession(activeSession.id);
                            showToast(`已删除：${activeSession.name}`);
                          }}
                          className="p-1 rounded cursor-pointer"
                          style={{color: theme.statusNeeded}}
                          title="删除此场次"
                          aria-label="删除此场次"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                    <input
                      type="text"
                      value={activeSession.speaker || ''}
                      onChange={(e) =>
                        onUpdateSession(activeSession.id, (s) => ({
                          ...s,
                          speaker: e.target.value,
                        }))
                      }
                      placeholder="讲员姓名"
                      className="w-full min-w-0 px-2.5 py-1.5 text-xs rounded-md outline-none"
                      style={inputStyle}
                      aria-label="讲员"
                    />
                    <input
                      type="text"
                      value={activeSession.sermonTitle || ''}
                      onChange={(e) =>
                        onUpdateSession(activeSession.id, (s) => ({
                          ...s,
                          sermonTitle: e.target.value,
                        }))
                      }
                      placeholder="证道题目"
                      className="w-full min-w-0 px-2.5 py-1.5 text-xs rounded-md outline-none"
                      style={inputStyle}
                      aria-label="证道题目"
                    />
                  </div>
                </div>

                <div className="relative">
                  <Search
                    className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{color: theme.textMuted}}
                  />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="搜索事工组、岗位名称或同工姓名…"
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-md outline-none"
                    style={inputStyle}
                  />
                </div>
              </div>

              {/* Group accordions */}
              <div className="space-y-3">
                {activeSession.groups.map((group, gIdx) => {
                  const matchesSearch =
                    !lowerQuery ||
                    group.name.toLowerCase().includes(lowerQuery) ||
                    group.roles.some(
                      (r) =>
                        r.title.toLowerCase().includes(lowerQuery) ||
                        r.leader.toLowerCase().includes(lowerQuery) ||
                        r.members.some((m) => m.toLowerCase().includes(lowerQuery))
                    );

                  if (!matchesSearch) return null;

                  const isExpanded = lowerQuery ? true : expandedGroupId === group.id;

                  return (
                    <div
                      key={group.id}
                      className="rounded-lg overflow-hidden"
                      style={{border: `1px solid ${theme.border}`, backgroundColor: subtleBg}}
                    >
                      {/* Group header bar */}
                      <div className="px-4 py-3 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedGroupId(isExpanded ? '' : group.id)
                          }
                          className="flex-1 text-left flex items-center gap-2 min-w-0 cursor-pointer"
                        >
                          <span
                            className="tabular-nums text-xs font-semibold shrink-0"
                            style={{color: accent}}
                          >
                            {String(gIdx + 1).padStart(2, '0')}
                          </span>
                          <span className="text-sm font-semibold truncate">{group.name}</span>
                          <span
                            className="text-xs tabular-nums shrink-0"
                            style={{color: theme.textMuted}}
                          >
                            ({group.roles.length} 岗)
                          </span>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveGroup(gIdx, -1)}
                            disabled={gIdx === 0}
                            className="w-7 h-7 rounded flex items-center justify-center cursor-pointer disabled:opacity-30"
                            style={{color: theme.textSecondary}}
                            title="上移组别"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveGroup(gIdx, 1)}
                            disabled={gIdx === activeSession.groups.length - 1}
                            className="w-7 h-7 rounded flex items-center justify-center cursor-pointer disabled:opacity-30"
                            style={{color: theme.textSecondary}}
                            title="下移组别"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteGroup(group.id)}
                            className="w-7 h-7 rounded flex items-center justify-center cursor-pointer hover:opacity-80"
                            style={{color: theme.statusNeeded}}
                            title="删除组别"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div
                          className="px-4 pb-4 pt-3 space-y-3"
                          style={{borderTop: `1px solid ${theme.border}`}}
                        >
                          {/* Group metadata inputs */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              type="text"
                              value={group.name}
                              onChange={(e) =>
                                mutateGroups((gs) =>
                                  gs.map((item) =>
                                    item.id === group.id ? {...item, name: e.target.value} : item
                                  )
                                )
                              }
                              placeholder="组别名称"
                              className="px-2.5 py-1.5 text-sm rounded-md outline-none"
                              style={inputStyle}
                            />
                            <input
                              type="text"
                              value={group.subtitle || ''}
                              onChange={(e) =>
                                mutateGroups((gs) =>
                                  gs.map((item) =>
                                    item.id === group.id
                                      ? {...item, subtitle: e.target.value}
                                      : item
                                  )
                                )
                              }
                              placeholder="副标题 / 集合时间提醒"
                              className="px-2.5 py-1.5 text-sm rounded-md outline-none"
                              style={inputStyle}
                            />
                          </div>

                          {/* Roles list */}
                          <div className="space-y-2.5 pt-1">
                            {group.roles.map((role, rIdx) => {
                              const roleMatch =
                                !lowerQuery ||
                                role.title.toLowerCase().includes(lowerQuery) ||
                                role.leader.toLowerCase().includes(lowerQuery) ||
                                role.members.some((m) => m.toLowerCase().includes(lowerQuery));
                              if (!roleMatch) return null;

                              return (
                                <div
                                  key={role.id}
                                  className="p-2.5 rounded-md flex items-center gap-2"
                                  style={{
                                    backgroundColor: theme.isDark
                                      ? 'rgba(0,0,0,0.2)'
                                      : '#FFFFFF',
                                    border: `1px solid ${theme.border}`,
                                  }}
                                >
                                  <span
                                    className="tabular-nums text-xs font-medium shrink-0 w-5 text-center"
                                    style={{color: accent}}
                                  >
                                    {String(rIdx + 1).padStart(2, '0')}
                                  </span>
                                  <input
                                    type="text"
                                    value={role.title}
                                    onChange={(e) =>
                                      handleUpdateRole(group.id, role.id, {
                                        title: e.target.value,
                                      })
                                    }
                                    placeholder="岗位名称"
                                    className="w-[34%] min-w-0 px-2.5 py-1.5 text-sm font-medium rounded outline-none"
                                    style={inputStyle}
                                  />
                                  <input
                                    type="text"
                                    value={
                                      role.members.length > 0
                                        ? [
                                            role.leader,
                                            ...role.members.filter(Boolean),
                                          ]
                                            .filter(Boolean)
                                            .join('、')
                                        : role.leader
                                    }
                                    onChange={(e) =>
                                      handleUpdateRole(group.id, role.id, {
                                        leader: e.target.value,
                                        members: [],
                                        note: '',
                                        status: 'confirmed',
                                      })
                                    }
                                    placeholder="服事人员（多人用顿号分隔）"
                                    className="flex-1 min-w-0 px-2.5 py-1.5 text-sm rounded outline-none"
                                    style={inputStyle}
                                  />
                                  <div className="flex items-center shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleMoveRole(group.id, rIdx, -1)}
                                      disabled={rIdx === 0}
                                      className="w-6 h-7 rounded flex items-center justify-center cursor-pointer disabled:opacity-25"
                                      style={{color: theme.textMuted}}
                                      title="上移岗位"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleMoveRole(group.id, rIdx, 1)}
                                      disabled={rIdx === group.roles.length - 1}
                                      className="w-6 h-7 rounded flex items-center justify-center cursor-pointer disabled:opacity-25"
                                      style={{color: theme.textMuted}}
                                      title="下移岗位"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteRole(group.id, role.id)}
                                      className="w-6 h-7 rounded flex items-center justify-center cursor-pointer"
                                      style={{color: theme.statusNeeded}}
                                      title="删除岗位"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleAddRole(group.id)}
                            className="w-full py-2 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer"
                            style={{
                              border: `1px dashed ${theme.border}`,
                              color: accent,
                            }}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>添加岗位</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add new ministry group */}
              <div
                className="pt-3 flex items-center gap-2 min-w-0"
                style={{borderTop: `1px solid ${theme.border}`}}
              >
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddGroup()}
                  placeholder="新事工组名称（如：翻译事工）"
                  className="flex-1 min-w-0 w-0 px-3 py-2 text-sm rounded-md outline-none"
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={handleAddGroup}
                  className="px-3.5 py-2 text-sm font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  style={{backgroundColor: accent, color: theme.accentTextOnFill}}
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>新增组别</span>
                </button>
              </div>
            </>
          )}

          {activeTab === 'header' && (
            <>
              {/* Church identity */}
              <section className="space-y-3">
                <h3 className="text-xs font-medium tracking-wider" style={{color: theme.textMuted}}>
                  教会抬头与经文
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs mb-1" style={{color: theme.textMuted}}>
                      教会名称
                    </label>
                    <input
                      type="text"
                      value={state.profile.name}
                      onChange={(e) => onUpdateProfile({name: e.target.value})}
                      className="w-full px-3 py-2 text-sm rounded-md outline-none"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block text-xs mb-1" style={{color: theme.textMuted}}>
                      大屏主标题
                    </label>
                    <input
                      type="text"
                      value={state.profile.eventTitle}
                      onChange={(e) => onUpdateProfile({eventTitle: e.target.value})}
                      className="w-full px-3 py-2 text-sm rounded-md outline-none"
                      style={inputStyle}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs mb-1" style={{color: theme.textMuted}}>
                    主日经文
                  </label>
                  <textarea
                    rows={2}
                    value={state.profile.scripture}
                    onChange={(e) => onUpdateProfile({scripture: e.target.value})}
                    className="w-full px-3 py-2 text-sm rounded-md outline-none resize-none"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-xs mb-1" style={{color: theme.textMuted}}>
                    经文出处
                  </label>
                  <input
                    type="text"
                    value={state.profile.scriptureRef}
                    onChange={(e) => onUpdateProfile({scriptureRef: e.target.value})}
                    className="w-full px-3 py-2 text-sm rounded-md outline-none"
                    style={inputStyle}
                  />
                </div>
              </section>

              {/* Current session details */}
              <section
                className="space-y-3 pt-4"
                style={{borderTop: `1px solid ${theme.border}`}}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-medium tracking-wider" style={{color: theme.textMuted}}>
                    当前场次信息
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onDuplicateSession(activeSession.id);
                        showToast('已复制当前场次');
                      }}
                      className="text-xs px-2.5 py-1 rounded cursor-pointer"
                      style={{backgroundColor: subtleBg, color: theme.textSecondary}}
                    >
                      复制场次
                    </button>
                    {state.sessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteSession(activeSession.id);
                          showToast('已删除场次');
                        }}
                        className="text-xs px-2.5 py-1 rounded cursor-pointer"
                        style={{backgroundColor: subtleBg, color: theme.statusNeeded}}
                      >
                        删除
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs mb-1" style={{color: theme.textMuted}}>
                      聚会日期（用于自动切换）
                    </label>
                    <input
                      type="date"
                      value={activeSession.serviceDate || ''}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        onUpdateSession(activeSession.id, (s) => ({
                          ...s,
                          serviceDate: nextDate || undefined,
                          dateLabel: nextDate ? formatChineseDateLabel(nextDate) : s.dateLabel,
                        }));
                      }}
                      className="w-full px-3 py-2 text-sm rounded-md outline-none tabular-nums"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block text-xs mb-1" style={{color: theme.textMuted}}>
                      聚会时间
                    </label>
                    <input
                      type="text"
                      value={activeSession.timeRange}
                      onChange={(e) =>
                        onUpdateSession(activeSession.id, (s) => ({
                          ...s,
                          timeRange: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm rounded-md outline-none"
                      style={inputStyle}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs mb-1" style={{color: theme.textMuted}}>
                      日期标注（大屏顶部显示）
                    </label>
                    <input
                      type="text"
                      value={activeSession.dateLabel}
                      onChange={(e) =>
                        onUpdateSession(activeSession.id, (s) => ({
                          ...s,
                          dateLabel: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm rounded-md outline-none"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block text-xs mb-1" style={{color: theme.textMuted}}>
                      讲员
                    </label>
                    <input
                      type="text"
                      value={activeSession.speaker || ''}
                      onChange={(e) =>
                        onUpdateSession(activeSession.id, (s) => ({
                          ...s,
                          speaker: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm rounded-md outline-none"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block text-xs mb-1" style={{color: theme.textMuted}}>
                      证道题目
                    </label>
                    <input
                      type="text"
                      value={activeSession.sermonTitle || ''}
                      onChange={(e) =>
                        onUpdateSession(activeSession.id, (s) => ({
                          ...s,
                          sermonTitle: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm rounded-md outline-none"
                      style={inputStyle}
                    />
                  </div>
                </div>

                {/* Add session */}
                <div className="flex gap-2 pt-2">
                  <input
                    type="text"
                    value={newSessionName}
                    onChange={(e) => setNewSessionName(e.target.value)}
                    placeholder="新增场次名称（如：第三堂 · 晚堂崇拜）"
                    className="flex-1 min-w-0 w-0 px-3 py-2 text-xs rounded-md outline-none"
                    style={inputStyle}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = newSessionName.trim();
                      if (!trimmed) return;
                      onAddSession(trimmed);
                      setNewSessionName('');
                      showToast(`已新增场次：${trimmed}`);
                    }}
                    className="px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    style={{backgroundColor: subtleBg, color: accent, border: `1px solid ${theme.border}`}}
                  >
                    + 新增场次
                  </button>
                </div>
              </section>

              {/* Announcements ticker editor */}
              <section
                className="space-y-3 pt-4"
                style={{borderTop: `1px solid ${theme.border}`}}
              >
                <h3 className="text-xs font-medium tracking-wider" style={{color: theme.textMuted}}>
                  滚动家事报道
                </h3>
                <div className="space-y-2">
                  {state.profile.announcements.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={item}
                        onChange={(e) => {
                          const next = [...state.profile.announcements];
                          next[idx] = e.target.value;
                          onUpdateProfile({announcements: next});
                        }}
                        className="flex-1 min-w-0 px-3 py-2 text-xs rounded-md outline-none"
                        style={inputStyle}
                      />
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => {
                            if (idx === 0) return;
                            const next = [...state.profile.announcements];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            onUpdateProfile({announcements: next});
                          }}
                          className="w-7 h-7 rounded flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-opacity"
                          style={{color: theme.textMuted}}
                          aria-label="上移家事报道"
                          title="上移"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === state.profile.announcements.length - 1}
                          onClick={() => {
                            if (idx === state.profile.announcements.length - 1) return;
                            const next = [...state.profile.announcements];
                            [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                            onUpdateProfile({announcements: next});
                          }}
                          className="w-7 h-7 rounded flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-opacity"
                          style={{color: theme.textMuted}}
                          aria-label="下移家事报道"
                          title="下移"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProfile({
                              announcements: state.profile.announcements.filter((_, i) => i !== idx),
                            })
                          }
                          className="w-7 h-7 rounded flex items-center justify-center cursor-pointer"
                          style={{color: theme.statusNeeded}}
                          aria-label="删除家事报道"
                          title="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newAnnouncement}
                    onChange={(e) => setNewAnnouncement(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newAnnouncement.trim()) {
                        onUpdateProfile({
                          announcements: [...state.profile.announcements, newAnnouncement.trim()],
                        });
                        setNewAnnouncement('');
                      }
                    }}
                    placeholder="添加一条新的家事报道…"
                    className="flex-1 min-w-0 w-0 px-3 py-2 text-xs rounded-md outline-none"
                    style={inputStyle}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newAnnouncement.trim()) return;
                      onUpdateProfile({
                        announcements: [...state.profile.announcements, newAnnouncement.trim()],
                      });
                      setNewAnnouncement('');
                    }}
                    className="px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0"
                    style={{backgroundColor: accent, color: theme.accentTextOnFill}}
                  >
                    添加
                  </button>
                </div>
              </section>

              {/* Font size adjustment */}
              <section
                className="space-y-3 pt-4"
                style={{borderTop: `1px solid ${theme.border}`}}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium tracking-wider" style={{color: theme.textMuted}}>
                    显示字号调节
                  </h3>
                  <span
                    className="tabular-nums text-xs font-semibold"
                    style={{color: accent}}
                  >
                    {Math.round(state.settings.fontScale * 100)}%
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={state.settings.fontScale <= 0.8}
                    onClick={() => {
                      const next = Math.max(0.8, Math.round((state.settings.fontScale - 0.05) * 100) / 100);
                      onUpdateSettings({fontScale: next});
                    }}
                    className="w-8 h-8 rounded-md flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-opacity"
                    style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`, color: theme.textPrimary}}
                    aria-label="减小字号"
                    title="减小 5%"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min={0.8}
                    max={1.5}
                    step={0.05}
                    value={state.settings.fontScale}
                    onChange={(e) => onUpdateSettings({fontScale: Number(e.target.value)})}
                    className="flex-1 min-w-0 control-slider"
                    style={{color: accent}}
                    aria-label="显示字号缩放滑块"
                  />
                  <button
                    type="button"
                    disabled={state.settings.fontScale >= 1.5}
                    onClick={() => {
                      const next = Math.min(1.5, Math.round((state.settings.fontScale + 0.05) * 100) / 100);
                      onUpdateSettings({fontScale: next});
                    }}
                    className="w-8 h-8 rounded-md flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-opacity"
                    style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`, color: theme.textPrimary}}
                    aria-label="增大字号"
                    title="增大 5%"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {[
                    {label: '90%', value: 0.9},
                    {label: '100%', value: 1},
                    {label: '110%', value: 1.1},
                    {label: '120%', value: 1.2},
                    {label: '135%', value: 1.35},
                  ].map((preset) => {
                    const active = Math.abs(state.settings.fontScale - preset.value) < 0.001;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => onUpdateSettings({fontScale: preset.value})}
                        className="py-1.5 rounded-md text-xs font-medium tabular-nums whitespace-nowrap cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? accent : subtleBg,
                          color: active ? theme.accentTextOnFill : theme.textSecondary,
                          border: `1px solid ${active ? accent : theme.border}`,
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <p className="text-[11px] leading-relaxed" style={{color: theme.textMuted}}>
                  调整后本机立即预览生效，点击顶部「立即同步」后推送至所有大屏终端。
                </p>
              </section>
            </>
          )}

          {activeTab === 'data' && (
            <>
              {/* Multi-device cloud sync */}
              <section
                className="p-4 rounded-lg space-y-3"
                style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`}}
              >
                <h3 className="text-sm font-semibold">跨终端云端实时同步（支持 GitHub Pages）</h3>
                <p className="text-xs leading-relaxed" style={{color: theme.textSecondary}}>
                  将下方「纯净大屏链接」在另一台电脑、电视大屏或投影仪浏览器中打开即可自动接收实时更新（大屏端无需登录）。管理员在手机或电脑上修改同工名字后，所有打开的大屏都会自动刷新。
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyProjectionLink}
                    className="px-4 py-2 text-xs font-semibold rounded-md flex items-center gap-2 cursor-pointer"
                    style={{backgroundColor: accent, color: theme.accentTextOnFill}}
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedLink ? '已复制纯净大屏链接' : '复制纯净大屏链接'}</span>
                  </button>
                  <span className="text-xs tabular-nums" style={{color: theme.textMuted}}>
                    频道：{roomId}
                  </span>
                </div>
              </section>

              {/* Show non-admin UID helper so owner can authorize them */}
              {authUser && !isAdmin && (
                <section
                  className="p-4 rounded-lg space-y-2"
                  style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`}}
                >
                  <div className="text-xs font-semibold">申请协作编辑权限</div>
                  <p className="text-xs leading-relaxed" style={{color: theme.textMuted}}>
                    当前账号仅具有查看权限。请复制下方 UID 发送给教会主管理员进行授权：
                  </p>
                  <div className="flex items-center gap-2">
                    <code
                      className="flex-1 px-2.5 py-1.5 text-xs rounded truncate select-all"
                      style={inputStyle}
                    >
                      {authUser.uid}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyUid}
                      className="px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap"
                      style={{backgroundColor: panelBg, border: `1px solid ${theme.border}`, color: theme.textPrimary}}
                    >
                      {copiedUid ? '已复制' : '复制 UID'}
                    </button>
                  </div>
                </section>
              )}

              {/* Admin delegation panel (unique owner account only) */}
              {authUser && isOwnerAdmin && (
                <section
                  className="p-4 rounded-lg space-y-3"
                  style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`}}
                >
                  <div className="flex items-center gap-1.5 text-sm font-semibold">
                    <UserPlus className="w-4 h-4" style={{color: accent}} />
                    <span>授权其他同工协同编辑</span>
                  </div>
                  <p className="text-xs" style={{color: theme.textMuted}}>
                    输入已登录同工的用户 UID 与称呼，即可授予其云端修改权限。
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={adminUidInput}
                      onChange={(e) => setAdminUidInput(e.target.value)}
                      placeholder="粘贴同工用户 UID"
                      className="px-2.5 py-1.5 text-xs rounded-md outline-none"
                      style={inputStyle}
                    />
                    <input
                      type="text"
                      value={adminNameInput}
                      onChange={(e) => setAdminNameInput(e.target.value)}
                      placeholder="同工称呼（如：李弟兄）"
                      className="px-2.5 py-1.5 text-xs rounded-md outline-none"
                      style={inputStyle}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleGrantAdmin}
                    className="px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer"
                    style={{backgroundColor: panelBg, border: `1px solid ${theme.border}`, color: accent}}
                  >
                    添加授权同工
                  </button>
                </section>
              )}

              {/* Export & Import */}
              <section className="space-y-3">
                <h3 className="text-xs font-medium tracking-wider" style={{color: theme.textMuted}}>
                  备份与表格导出
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => exportSessionAsCsv(activeSession)}
                    className="py-3 px-4 rounded-lg text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
                    style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`, color: theme.textPrimary}}
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>导出当前场次 CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportStateAsJson(state)}
                    className="py-3 px-4 rounded-lg text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
                    style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`, color: theme.textPrimary}}
                  >
                    <Download className="w-4 h-4" />
                    <span>备份全部配置 JSON</span>
                  </button>
                </div>

                <input
                  ref={importRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportJson}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => importRef.current?.click()}
                  className="w-full py-3 px-4 rounded-lg text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
                  style={{border: `1px dashed ${theme.border}`, color: theme.textSecondary}}
                >
                  <Upload className="w-4 h-4" />
                  <span>导入 JSON 备份文件</span>
                </button>
              </section>
            </>
          )}
            </>
          )}
        </div>
      </aside>

      <RosterImageImportModal
        open={showImageImport}
        onClose={() => setShowImageImport(false)}
        authUser={authUser}
        activeSession={activeSession}
        theme={theme}
        accent={accent}
        onImportColumns={(columns, mode, meta) => {
          const result = onImportParsedColumns(columns, mode, activeSession.id, meta);
          if (result.created > 0 || result.updated > 0) {
            const parts: string[] = [];
            if (result.created > 0) parts.push(`新增 ${result.created} 个主日`);
            if (result.updated > 0) parts.push(`更新 ${result.updated} 个主日`);
            if (result.capped) parts.push('部分因超过 12 个上限未新增');
            showToast(`已导入：${parts.join('，')}（请点击「立即同步」上屏）`);
          } else if (result.capped) {
            showToast('场次已达 12 个上限，请先删除过期主日后再导入');
          }
        }}
      />
    </div>
  );
};
