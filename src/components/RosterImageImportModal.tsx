import React, {useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  ImageUp,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import {
  ParsedRosterColumn,
  ParsedRosterResponse,
  PRESET_JAN_31_ROSTER,
} from '../data/presets';
import {ServiceSession, ThemePalette} from '../types/roster';
import {prepareRosterImageForUpload} from '../utils/image';

interface RosterImageImportModalProps {
  open: boolean;
  onClose: () => void;
  authUser: User | null;
  activeSession: ServiceSession;
  theme: ThemePalette;
  accent: string;
  onImportColumns: (
    columns: ParsedRosterColumn[],
    mode: 'by-date' | 'replace-current',
    meta?: {churchName?: string; scripture?: string; scriptureRef?: string}
  ) => void;
}

export const RosterImageImportModal: React.FC<RosterImageImportModalProps> = ({
  open,
  onClose,
  authUser,
  activeSession,
  theme,
  accent,
  onImportColumns,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedRosterResponse | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [activePreviewIdx, setActivePreviewIdx] = useState(0);
  const [importMode, setImportMode] = useState<'by-date' | 'replace-current'>('by-date');
  const [applyHeaderMeta, setApplyHeaderMeta] = useState(false);

  if (!open) return null;

  const panelBg = theme.isDark ? '#121A2A' : '#FFFFFF';
  const subtleBg = theme.isDark ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.04)';
  const inputBg = theme.isDark ? 'rgba(15,23,42,0.65)' : '#F8FAFC';

  const resetAll = () => {
    setPreviewUrl(null);
    setParsing(false);
    setErrorMsg(null);
    setParsed(null);
    setSelectedIndices([]);
    setActivePreviewIdx(0);
    setApplyHeaderMeta(false);
  };

  const handleClose = () => {
    if (parsing) return;
    resetAll();
    onClose();
  };

  const handleLoadPresetJan31 = () => {
    setErrorMsg(null);
    setPreviewUrl(null);
    const cloned: ParsedRosterColumn = {
      ...PRESET_JAN_31_ROSTER,
      roles: PRESET_JAN_31_ROSTER.roles.map((r) => ({...r})),
    };
    setParsed({
      churchName: '伯特利教会',
      title: '2027年1月份主日事工汇总表',
      year: 2027,
      month: 1,
      scripture: '至于我和我家，我们必定事奉耶和华。',
      scriptureRef: '约书亚记 24:15',
      columns: [cloned],
    });
    setSelectedIndices([0]);
    setActivePreviewIdx(0);
    setImportMode('by-date');
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!authUser) {
      setErrorMsg('请先登录管理员账号后再上传识别');
      return;
    }

    setErrorMsg(null);
    setParsed(null);
    setSelectedIndices([]);
    setParsing(true);

    try {
      const prepared = await prepareRosterImageForUpload(file);
      setPreviewUrl(prepared.previewUrl);

      const requestParse = async (forceRefreshToken: boolean): Promise<Partial<ParsedRosterResponse>> => {
        const idToken = await authUser.getIdToken(forceRefreshToken);
        const response = await fetch('/api/parse-roster-image', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream, application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            mimeType: prepared.mimeType,
            base64: prepared.base64,
          }),
        });

        if (response.status === 401 && !forceRefreshToken) {
          return requestParse(true);
        }

        const contentType = (response.headers.get('content-type') || '').toLowerCase();

        if (!response.ok) {
          let errMsg = '';
          if (contentType.includes('application/json')) {
            const errBody = (await response.json().catch(() => ({}))) as {error?: string};
            errMsg = errBody.error || '';
          }
          if (!errMsg) {
            if (response.status === 404) {
              errMsg = '当前访问地址暂未启用图片识别接口，请在最新预览页面重试或重新发布应用';
            } else if (response.status === 413) {
              errMsg = '图片体积过大，请裁剪至表格区域后再上传';
            } else if (response.status === 502 || response.status === 504) {
              errMsg = '识别服务响应超时，请裁剪至单月或单周表格后重试';
            } else {
              errMsg = `识别失败（HTTP ${response.status}）`;
            }
          }
          throw new Error(errMsg);
        }

        if (contentType.includes('text/event-stream')) {
          const reader = response.body?.getReader();
          if (!reader) {
            throw new Error('识别响应中断，请稍后重试');
          }
          const decoder = new TextDecoder();
          let buffer = '';
          let finalResult: Partial<ParsedRosterResponse> | null = null;
          let streamError: string | null = null;

          const processBlock = (block: string) => {
            const lines = block.split('\n');
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of lines) {
              if (line.startsWith(':')) continue;
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length === 0) return;
            const payloadStr = dataLines.join('\n');
            let parsedPayload: (Partial<ParsedRosterResponse> & {error?: string}) | null = null;
            try {
              parsedPayload = JSON.parse(payloadStr) as Partial<ParsedRosterResponse> & {
                error?: string;
              };
            } catch {
              if (eventName === 'error' || eventName === 'result') {
                streamError = '识别结果解析异常，请重试';
              }
              return;
            }
            if (eventName === 'error') {
              streamError = parsedPayload.error || '图片识别失败，请稍后重试';
            } else if (eventName === 'result') {
              finalResult = parsedPayload;
            }
          };

          while (true) {
            const {value, done} = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, {stream: true}).replace(/\r\n/g, '\n');
            let sepIdx = buffer.indexOf('\n\n');
            while (sepIdx !== -1) {
              const block = buffer.slice(0, sepIdx);
              buffer = buffer.slice(sepIdx + 2);
              processBlock(block);
              sepIdx = buffer.indexOf('\n\n');
            }
          }
          if (buffer.trim()) {
            processBlock(buffer.trim());
          }
          if (streamError) {
            throw new Error(streamError);
          }
          if (!finalResult) {
            throw new Error('识别连接提前结束，请稍后重试');
          }
          return finalResult;
        }

        const data = (await response.json().catch(() => {
          throw new Error('识别接口返回了非预期内容，请刷新页面后重试');
        })) as Partial<ParsedRosterResponse> & {error?: string};
        return data;
      };

      const data = await requestParse(false);

      if (!Array.isArray(data.columns) || data.columns.length === 0) {
        throw new Error('未能从图片中识别出有效的日期列，请更换清晰图片重试');
      }

      const cleanResult: ParsedRosterResponse = {
        churchName: data.churchName || '',
        title: data.title || '',
        year: data.year || 0,
        month: data.month || 0,
        scripture: data.scripture || '',
        scriptureRef: data.scriptureRef || '',
        columns: data.columns,
      };

      setParsed(cleanResult);
      // Default select only the last column if multiple dates (easy to toggle more) or all when single
      const defaultIdx = cleanResult.columns.length - 1;
      setSelectedIndices([defaultIdx]);
      setActivePreviewIdx(defaultIdx);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '图片识别失败，请重试');
    } finally {
      setParsing(false);
    }
  };

  const toggleColumnSelection = (idx: number) => {
    setActivePreviewIdx(idx);
    if (importMode === 'replace-current') {
      setSelectedIndices([idx]);
      return;
    }
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) {
        return prev.length > 1 ? prev.filter((i) => i !== idx) : prev;
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const handleRoleLeaderChange = (colIdx: number, roleIdx: number, value: string) => {
    setParsed((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        columns: prev.columns.map((col, cIdx) => {
          if (cIdx !== colIdx) return col;
          const nextRoles = col.roles.map((role, rIdx) =>
            rIdx === roleIdx ? {...role, leader: value} : role
          );
          const sermonLeader = nextRoles.find((r) => r.title === '证道')?.leader;
          return {
            ...col,
            speaker: sermonLeader !== undefined ? sermonLeader : col.speaker,
            roles: nextRoles,
          };
        }),
      };
    });
  };

  const handleConfirmImport = () => {
    if (!parsed || selectedIndices.length === 0) return;
    const picked = selectedIndices
      .map((idx) => parsed.columns[idx])
      .filter((col): col is ParsedRosterColumn => Boolean(col));
    if (picked.length === 0) return;

    onImportColumns(
      picked,
      importMode,
      applyHeaderMeta
        ? {
            churchName: parsed.churchName || undefined,
            scripture: parsed.scripture || undefined,
            scriptureRef: parsed.scriptureRef || undefined,
          }
        : undefined
    );
    resetAll();
    onClose();
  };

  const previewColumn = parsed?.columns[activePreviewIdx] || parsed?.columns[0] || null;
  const mainRoles = previewColumn
    ? previewColumn.roles
        .map((r, idx) => ({...r, origIdx: idx}))
        .filter((r) => r.group !== 'school')
    : [];
  const schoolRoles = previewColumn
    ? previewColumn.roles
        .map((r, idx) => ({...r, origIdx: idx}))
        .filter((r) => r.group === 'school')
    : [];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="上传排班表图片"
    >
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={handleClose}
      />
      <div
        className="relative z-10 w-full max-w-2xl max-h-[90vh] rounded-xl shadow-2xl flex flex-col overflow-hidden"
        style={{
          backgroundColor: panelBg,
          color: theme.textPrimary,
          border: `1px solid ${theme.border}`,
        }}
      >
        {/* Header */}
        <header
          className="px-5 py-3.5 flex items-center justify-between shrink-0"
          style={{borderBottom: `1px solid ${theme.border}`}}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ImageUp className="w-5 h-5 shrink-0" style={{color: accent}} />
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-semibold tracking-wide truncate">
                上传排班表图片导入
              </h3>
              <p className="text-[11px] truncate" style={{color: theme.textMuted}}>
                自动识别表格中的日期、岗位与姓名，核对后再导入本地草稿
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={parsing}
            className="p-1.5 rounded-md cursor-pointer disabled:opacity-40"
            style={{color: theme.textMuted}}
            aria-label="关闭弹窗"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto roster-scroll p-5 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />

          {/* Upload drop area */}
          {!parsed && (
            <div className="space-y-3">
              <button
                type="button"
                disabled={parsing}
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-xl p-6 sm:p-8 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer transition-colors disabled:opacity-70"
                style={{
                  backgroundColor: subtleBg,
                  border: `1.5px dashed ${theme.border}`,
                }}
              >
                {parsing ? (
                  <>
                    <Loader2 className="w-8 h-8 animate-spin" style={{color: accent}} />
                    <div className="text-sm font-medium">正在识别排班表内容…</div>
                    <p className="text-xs" style={{color: theme.textMuted}}>
                      表格列较多时通常需要 5–15 秒，请稍候
                    </p>
                  </>
                ) : (
                  <>
                    <Upload className="w-8 h-8" style={{color: accent}} />
                    <div className="text-sm font-medium">点击选择排班表图片（PNG / JPG / WebP）</div>
                    <p className="text-xs" style={{color: theme.textMuted}}>
                      支持整月汇总表截图或单周排班表，识别后可勾选要导入的指定日期
                    </p>
                  </>
                )}
              </button>

              {previewUrl && parsing && (
                <div
                  className="rounded-lg overflow-hidden max-h-40 flex items-center justify-center"
                  style={{border: `1px solid ${theme.border}`, backgroundColor: '#fff'}}
                >
                  <img
                    src={previewUrl}
                    alt="待识别的排班表预览"
                    className="max-h-40 w-auto object-contain"
                  />
                </div>
              )}

              {/* Quick preset shortcut for the verified 2027-01-31 roster */}
              {!parsing && (
                <div
                  className="rounded-lg p-3 flex items-center justify-between gap-3 flex-wrap"
                  style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`}}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium">已核对的 2027年1月31日 排班名单</div>
                    <div className="text-[11px] mt-0.5" style={{color: theme.textMuted}}>
                      主日事工岗位 16 项 · 主日学与团契 8 项
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadPresetJan31}
                    className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap"
                    style={{
                      backgroundColor: accent,
                      color: theme.accentTextOnFill,
                    }}
                  >
                    预览并导入 1月31日
                  </button>
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div
              className="rounded-lg px-3.5 py-2.5 text-xs leading-relaxed"
              style={{
                backgroundColor: 'rgba(223,130,122,0.12)',
                border: `1px solid ${theme.statusNeeded}`,
                color: theme.statusNeeded,
              }}
            >
              {errorMsg}
            </div>
          )}

          {/* Parsed preview & inline corrections */}
          {parsed && previewColumn && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs" style={{color: theme.statusConfirmed}}>
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    已读取 {parsed.columns.length} 个日期列
                    {parsed.title ? ` · ${parsed.title}` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                  style={{border: `1px solid ${theme.border}`, color: theme.textSecondary}}
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>重新上传图片</span>
                </button>
              </div>

              {/* Date column picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium">选择要导入的日期列：</span>
                  {parsed.columns.length > 1 && importMode === 'by-date' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedIndices.length === parsed.columns.length) {
                          setSelectedIndices([activePreviewIdx]);
                        } else {
                          setSelectedIndices(parsed.columns.map((_, i) => i));
                        }
                      }}
                      className="text-[11px] cursor-pointer"
                      style={{color: accent}}
                    >
                      {selectedIndices.length === parsed.columns.length ? '仅保留当前' : '全选所有日期'}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {parsed.columns.map((col, idx) => {
                    const checked = selectedIndices.includes(idx);
                    const viewing = idx === activePreviewIdx;
                    return (
                      <button
                        key={`${col.serviceDate || col.dateLabel}-${idx}`}
                        type="button"
                        onClick={() => toggleColumnSelection(idx)}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                        style={{
                          backgroundColor: checked ? accent : subtleBg,
                          color: checked ? theme.accentTextOnFill : theme.textPrimary,
                          border: `1.5px solid ${viewing ? accent : theme.border}`,
                        }}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                        <span>{col.dateLabel || col.serviceDate}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Import mode */}
              <div
                className="rounded-lg p-3 space-y-2"
                style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`}}
              >
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'by-date'}
                      onChange={() => setImportMode('by-date')}
                      className="accent-current"
                    />
                    <span>按日期新建 / 更新场次</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'replace-current'}
                      onChange={() => {
                        setImportMode('replace-current');
                        setSelectedIndices([activePreviewIdx]);
                      }}
                      className="accent-current"
                    />
                    <span>覆盖当前场次（{activeSession.name}）</span>
                  </label>
                </div>

                {(parsed.churchName || parsed.scripture) && (
                  <label
                    className="flex items-center gap-2 text-[11px] cursor-pointer pt-1"
                    style={{color: theme.textSecondary}}
                  >
                    <input
                      type="checkbox"
                      checked={applyHeaderMeta}
                      onChange={(e) => setApplyHeaderMeta(e.target.checked)}
                      className="accent-current"
                    />
                    <span>
                      同时更新顶部教会名称 / 主日经文
                      {parsed.churchName ? `（${parsed.churchName}）` : ''}
                    </span>
                  </label>
                )}
              </div>

              {/* Editable role preview */}
              <div className="space-y-3">
                <div className="text-[11px]" style={{color: theme.textMuted}}>
                  预览「{previewColumn.dateLabel}」
                  {previewColumn.serviceDate ? `（${previewColumn.serviceDate}）` : ''}
                  ：如有个别错别字可直接修改后再导入
                </div>

                {mainRoles.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold" style={{color: accent}}>
                      主日事工岗位（{mainRoles.length} 项）
                    </div>
                    <div
                      className="rounded-lg divide-y overflow-hidden"
                      style={{border: `1px solid ${theme.border}`}}
                    >
                      {mainRoles.map((r) => (
                        <div
                          key={`${r.origIdx}-${r.title}`}
                          className="flex items-center gap-2 px-3 py-1.5 text-xs"
                          style={{borderColor: theme.border}}
                        >
                          <span className="w-20 shrink-0 font-medium truncate">{r.title}</span>
                          <input
                            type="text"
                            value={r.leader}
                            placeholder="（空）"
                            onChange={(e) =>
                              handleRoleLeaderChange(activePreviewIdx, r.origIdx, e.target.value)
                            }
                            className="flex-1 min-w-0 px-2 py-1 rounded text-xs"
                            style={{
                              backgroundColor: inputBg,
                              color: theme.textPrimary,
                              border: `1px solid ${theme.border}`,
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {schoolRoles.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold" style={{color: accent}}>
                      主日学与团契（{schoolRoles.length} 项）
                    </div>
                    <div
                      className="rounded-lg divide-y overflow-hidden"
                      style={{border: `1px solid ${theme.border}`}}
                    >
                      {schoolRoles.map((r) => (
                        <div
                          key={`${r.origIdx}-${r.title}`}
                          className="flex items-center gap-2 px-3 py-1.5 text-xs"
                          style={{borderColor: theme.border}}
                        >
                          <span className="w-20 shrink-0 font-medium truncate">{r.title}</span>
                          <input
                            type="text"
                            value={r.leader}
                            placeholder="（空）"
                            onChange={(e) =>
                              handleRoleLeaderChange(activePreviewIdx, r.origIdx, e.target.value)
                            }
                            className="flex-1 min-w-0 px-2 py-1 rounded text-xs"
                            style={{
                              backgroundColor: inputBg,
                              color: theme.textPrimary,
                              border: `1px solid ${theme.border}`,
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <footer
          className="px-5 py-3 flex items-center justify-between gap-3 shrink-0"
          style={{borderTop: `1px solid ${theme.border}`, backgroundColor: subtleBg}}
        >
          <span className="text-[11px]" style={{color: theme.textMuted}}>
            导入后保存在本地草稿，点击「立即同步」才会更新到所有大屏
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleClose}
              disabled={parsing}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-40"
              style={{border: `1px solid ${theme.border}`, color: theme.textSecondary}}
            >
              取消
            </button>
            <button
              type="button"
              disabled={!parsed || selectedIndices.length === 0 || parsing}
              onClick={handleConfirmImport}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
              style={{backgroundColor: accent, color: theme.accentTextOnFill}}
            >
              确认导入{parsed && selectedIndices.length > 0 ? `（${selectedIndices.length} 列）` : ''}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
