import React, {useRef, useState} from 'react';
import {
  Check,
  Image as ImageIcon,
  Pause,
  Play,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import {ACCENT_SWATCHES, DEFAULT_SETTINGS, SANCTUARY_BACKDROP_URL, THEME_LIST} from '../data/defaults';
import {CLOUD_BACKDROP_PREFIX, compressBackdropImage} from '../utils/image';
import {
  CardCorner,
  CardSurfaceStyle,
  DisplaySettings,
  FontStyle,
  LayoutMode,
  ScrollMode,
  ThemePalette,
} from '../types/roster';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: DisplaySettings;
  onUpdate: (partial: Partial<DisplaySettings>) => void;
  theme: ThemePalette;
  accent: string;
}

type SettingsTab = 'style' | 'layout' | 'scroll';

const SPEED_PRESETS = [
  {label: '极慢', value: 14},
  {label: '舒缓', value: 26},
  {label: '标准', value: 42},
  {label: '较快', value: 68},
];

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  onClose,
  settings,
  onUpdate,
  theme,
  accent,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('style');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const panelBg = theme.isDark ? '#121A2A' : '#FFFFFF';
  const subtleBg = theme.isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)';

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingImage(true);
    setUploadError(null);
    try {
      const compressed = await compressBackdropImage(file);
      onUpdate({
        backdropImageUrl: compressed.dataUrl,
        useBackdropImage: true,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '图片处理失败，请重试');
    } finally {
      setUploadingImage(false);
    }
  };

  const ToggleRow: React.FC<{
    label: string;
    description?: string;
    checked: boolean;
    onChange: (next: boolean) => void;
  }> = ({label, description, checked, onChange}) => (
    <div
      className="flex items-center justify-between gap-4 py-3"
      style={{borderBottom: `1px solid ${theme.border}`}}
    >
      <div className="min-w-0">
        <div className="text-sm font-medium" style={{color: theme.textPrimary}}>
          {label}
        </div>
        {description && (
          <div className="text-xs mt-0.5" style={{color: theme.textMuted}}>
            {description}
          </div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="relative w-11 h-6 rounded-full shrink-0 transition-colors cursor-pointer"
        style={{
          backgroundColor: checked ? accent : theme.isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.16)',
        }}
      >
        <span
          className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform"
          style={{
            transform: checked ? 'translateX(20px)' : 'translateX(0)',
          }}
        />
      </button>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end overflow-hidden overscroll-none"
      onWheel={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
    >
      {/* Soft backdrop */}
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px] touch-none"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer panel */}
      <aside
        className="relative z-10 w-full max-w-[440px] h-full flex flex-col shadow-2xl overflow-hidden overscroll-none select-none"
        style={{
          backgroundColor: panelBg,
          color: theme.textPrimary,
          borderLeft: `1px solid ${theme.border}`,
        }}
        aria-label="显示样式与滚动设置"
      >
        {/* Drawer header */}
        <div
          className="shrink-0 px-6 py-4 flex items-center justify-between"
          style={{borderBottom: `1px solid ${theme.border}`}}
        >
          <div>
            <h2 className="text-base font-semibold tracking-wide">显示样式与滚动设置</h2>
            <p className="text-xs mt-0.5" style={{color: theme.textMuted}}>
              本机立即生效，管理员点击「立即同步」后推送至云端大屏
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
            style={{color: theme.textSecondary, backgroundColor: subtleBg}}
            aria-label="关闭设置面板"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segment tabs */}
        <div
          className="shrink-0 px-6 pt-3 pb-3 flex gap-1"
          style={{borderBottom: `1px solid ${theme.border}`}}
        >
          {(
            [
              {id: 'style', label: '视觉主题'},
              {id: 'layout', label: '排版与内容'},
              {id: 'scroll', label: '滚动速度'},
            ] as {id: SettingsTab; label: string}[]
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className="flex-1 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: active ? accent : subtleBg,
                  color: active ? theme.accentTextOnFill : theme.textSecondary,
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y roster-scroll px-5 sm:px-6 py-5 space-y-6">
          {activeTab === 'style' && (
            <>
              {/* Theme presets */}
              <section className="space-y-3">
                <h3 className="text-xs font-medium tracking-wider" style={{color: theme.textMuted}}>
                  配色方案
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  {THEME_LIST.map((preset) => {
                    const selected = settings.themeId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onUpdate({themeId: preset.id, customAccent: null})}
                        className="p-3 text-left rounded-lg transition-all cursor-pointer relative"
                        style={{
                          backgroundColor: preset.bg,
                          border: `1.5px solid ${selected ? accent : preset.border}`,
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className="text-sm font-semibold"
                            style={{color: preset.textPrimary}}
                          >
                            {preset.name}
                          </span>
                          {selected && (
                            <span
                              className="w-4 h-4 rounded-full flex items-center justify-center"
                              style={{backgroundColor: preset.defaultAccent, color: preset.accentTextOnFill}}
                            >
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-2">
                          <span
                            className="h-2.5 flex-1 rounded-sm"
                            style={{backgroundColor: preset.surface, border: `1px solid ${preset.border}`}}
                          />
                          <span
                            className="w-6 h-2.5 rounded-sm"
                            style={{backgroundColor: preset.defaultAccent}}
                          />
                        </div>
                        <div
                          className="text-[11px] mt-2 leading-tight"
                          style={{color: preset.textMuted}}
                        >
                          {preset.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Accent color */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-medium tracking-wider" style={{color: theme.textMuted}}>
                    强调色
                  </h3>
                  {settings.customAccent && (
                    <button
                      type="button"
                      onClick={() => onUpdate({customAccent: null})}
                      className="text-xs cursor-pointer hover:underline"
                      style={{color: theme.textMuted}}
                    >
                      恢复默认
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {ACCENT_SWATCHES.map((swatch) => {
                    const isSelected = accent.toLowerCase() === swatch.color.toLowerCase();
                    return (
                      <button
                        key={swatch.color}
                        type="button"
                        onClick={() => onUpdate({customAccent: swatch.color})}
                        title={swatch.label}
                        className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-transform hover:scale-105"
                        style={{
                          backgroundColor: swatch.color,
                          boxShadow: isSelected ? `0 0 0 2px ${panelBg}, 0 0 0 4px ${swatch.color}` : 'none',
                        }}
                      >
                        {isSelected && <Check className="w-4 h-4 text-white drop-shadow" />}
                      </button>
                    );
                  })}
                  <label
                    className="h-9 px-3 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    style={{backgroundColor: subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}`}}
                  >
                    <span>自定义</span>
                    <input
                      type="color"
                      value={accent}
                      onChange={(e) => onUpdate({customAccent: e.target.value})}
                      className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                    />
                  </label>
                </div>
              </section>

              {/* Backdrop image */}
              <section className="space-y-3 pt-2" style={{borderTop: `1px solid ${theme.border}`}}>
                <ToggleRow
                  label="显示背景氛围图"
                  description="使用柔和圣殿建筑纹理作为底层背景"
                  checked={settings.useBackdropImage}
                  onChange={(next) => onUpdate({useBackdropImage: next})}
                />

                {settings.useBackdropImage && (
                  <div className="space-y-3 pt-1">
                    <div className="flex items-center justify-between text-sm">
                      <span style={{color: theme.textSecondary}}>背景图可见度</span>
                      <span className="tabular-nums text-xs" style={{color: theme.textMuted}}>
                        {Math.round(settings.backdropOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.04}
                      max={0.45}
                      step={0.02}
                      value={settings.backdropOpacity}
                      onChange={(e) => onUpdate({backdropOpacity: Number(e.target.value)})}
                      className="w-full control-slider"
                      style={{color: accent}}
                    />

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleImageUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingImage}
                        onClick={() => fileInputRef.current?.click()}
                        className="flex-1 py-2 px-3 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                        style={{backgroundColor: subtleBg, color: theme.textPrimary, border: `1px solid ${theme.border}`}}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingImage ? '正在压缩…' : '上传教堂图片'}</span>
                      </button>
                      {settings.backdropImageUrl !== SANCTUARY_BACKDROP_URL && (
                        <button
                          type="button"
                          onClick={() => {
                            setUploadError(null);
                            onUpdate({backdropImageUrl: SANCTUARY_BACKDROP_URL});
                          }}
                          className="py-2 px-3 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                          style={{backgroundColor: subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}`}}
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>默认图</span>
                        </button>
                      )}
                    </div>
                    {uploadError ? (
                      <p className="text-[11px] leading-relaxed" style={{color: theme.statusNeeded}}>
                        {uploadError}
                      </p>
                    ) : settings.backdropImageUrl?.startsWith('data:') ? (
                      <p className="text-[11px] leading-relaxed" style={{color: accent}}>
                        已自动压缩就绪（待同步），请前往「名单管理」点击「立即同步」推送至其他终端。
                      </p>
                    ) : settings.backdropImageUrl?.startsWith(CLOUD_BACKDROP_PREFIX) ? (
                      <p className="text-[11px] leading-relaxed" style={{color: theme.textMuted}}>
                        当前使用已同步的云端自定义背景图。
                      </p>
                    ) : null}
                  </div>
                )}
              </section>

              {/* Card style */}
              <section className="space-y-4 pt-2" style={{borderTop: `1px solid ${theme.border}`}}>
                <div className="space-y-2">
                  <span className="text-xs font-medium" style={{color: theme.textMuted}}>
                    卡片样式
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        {id: 'bordered', label: '细线边框'},
                        {id: 'elevated', label: '微阴影浮层'},
                        {id: 'minimal', label: '极简无框'},
                      ] as {id: CardSurfaceStyle; label: string}[]
                    ).map((item) => {
                      const active = settings.cardSurfaceStyle === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onUpdate({cardSurfaceStyle: item.id})}
                          className="py-2 text-xs font-medium rounded-md cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? accent : subtleBg,
                            color: active ? theme.accentTextOnFill : theme.textSecondary,
                          }}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium" style={{color: theme.textMuted}}>
                    圆角风格
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        {id: 'sharp', label: '端庄直角'},
                        {id: 'soft', label: '柔和微圆'},
                        {id: 'rounded', label: '饱满圆角'},
                      ] as {id: CardCorner; label: string}[]
                    ).map((item) => {
                      const active = settings.cardCorner === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onUpdate({cardCorner: item.id})}
                          className="py-2 text-xs font-medium rounded-md cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? accent : subtleBg,
                            color: active ? theme.accentTextOnFill : theme.textSecondary,
                          }}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            </>
          )}

          {activeTab === 'layout' && (
            <>
              {/* Layout mode */}
              <section className="space-y-3">
                <h3 className="text-xs font-medium tracking-wider" style={{color: theme.textMuted}}>
                  展示版式
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {id: 'grid', label: '分栏卡片'},
                      {id: 'list', label: '宽幅清单'},
                      {id: 'spotlight', label: '焦点轮播'},
                    ] as {id: LayoutMode; label: string}[]
                  ).map((item) => {
                    const active = settings.layoutMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onUpdate({
                            layoutMode: item.id,
                            scrollMode: item.id === 'spotlight' ? 'paged' : settings.scrollMode === 'paged' ? 'continuous' : settings.scrollMode,
                          });
                        }}
                        className="py-2.5 text-sm font-medium rounded-md cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? accent : subtleBg,
                          color: active ? theme.accentTextOnFill : theme.textSecondary,
                        }}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Columns selector */}
              {settings.layoutMode === 'grid' && (
                <section className="space-y-2.5">
                  <div className="text-xs font-medium" style={{color: theme.textMuted}}>
                    每行列数（宽屏大屏）
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {([2, 3, 4] as const).map((cols) => {
                      const active = settings.gridColumns === cols;
                      return (
                        <button
                          key={cols}
                          type="button"
                          onClick={() => onUpdate({gridColumns: cols})}
                          className="py-2 text-sm tabular-nums font-medium rounded-md cursor-pointer"
                          style={{
                            backgroundColor: active ? accent : subtleBg,
                            color: active ? theme.accentTextOnFill : theme.textSecondary,
                          }}
                        >
                          {cols} 列
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {settings.layoutMode === 'spotlight' && (
                <section className="space-y-2.5">
                  <div className="text-xs font-medium" style={{color: theme.textMuted}}>
                    每页焦点展示组数
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {([1, 2, 3] as const).map((num) => {
                      const active = settings.spotlightPerPage === num;
                      return (
                        <button
                          key={num}
                          type="button"
                          onClick={() => onUpdate({spotlightPerPage: num})}
                          className="py-2 text-sm tabular-nums font-medium rounded-md cursor-pointer"
                          style={{
                            backgroundColor: active ? accent : subtleBg,
                            color: active ? theme.accentTextOnFill : theme.textSecondary,
                          }}
                        >
                          {num} 组
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Font family & scale */}
              <section className="space-y-4 pt-2" style={{borderTop: `1px solid ${theme.border}`}}>
                <div className="space-y-2">
                  <span className="text-xs font-medium" style={{color: theme.textMuted}}>
                    标题字体风格
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {id: 'serif', label: '衬线庄重 (宋体)'},
                        {id: 'sans', label: '黑体清晰 (无衬线)'},
                      ] as {id: FontStyle; label: string}[]
                    ).map((item) => {
                      const active = settings.fontStyle === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onUpdate({fontStyle: item.id})}
                          className="py-2.5 text-sm font-medium rounded-md cursor-pointer"
                          style={{
                            backgroundColor: active ? accent : subtleBg,
                            color: active ? theme.accentTextOnFill : theme.textSecondary,
                          }}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span style={{color: theme.textSecondary}}>整体字号缩放</span>
                    <span className="tabular-nums font-medium" style={{color: accent}}>
                      {Math.round(settings.fontScale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={1.5}
                    step={0.05}
                    value={settings.fontScale}
                    onChange={(e) => onUpdate({fontScale: Number(e.target.value)})}
                    className="w-full control-slider"
                    style={{color: accent}}
                  />
                  <div className="flex justify-between text-[11px]" style={{color: theme.textMuted}}>
                    <span>紧凑远览</span>
                    <span>标准</span>
                    <span>超大远观</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium" style={{color: theme.textMuted}}>
                    信息间距密度
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        {id: 'compact', label: '紧凑'},
                        {id: 'comfortable', label: '标准'},
                        {id: 'spacious', label: '舒展'},
                      ] as const
                    ).map((item) => {
                      const active = settings.density === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onUpdate({density: item.id})}
                          className="py-2 text-xs font-medium rounded-md cursor-pointer"
                          style={{
                            backgroundColor: active ? accent : subtleBg,
                            color: active ? theme.accentTextOnFill : theme.textSecondary,
                          }}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Visibility toggles */}
              <section className="pt-2" style={{borderTop: `1px solid ${theme.border}`}}>
                <h3 className="text-xs font-medium tracking-wider mb-1" style={{color: theme.textMuted}}>
                  内容显示开关
                </h3>
                <ToggleRow
                  label="显示主日经文"
                  checked={settings.showScripture}
                  onChange={(next) => onUpdate({showScripture: next})}
                />
                <ToggleRow
                  label="显示证道题目与讲员"
                  checked={settings.showSermonInfo}
                  onChange={(next) => onUpdate({showSermonInfo: next})}
                />
                <ToggleRow
                  label="显示事工组别副标题"
                  checked={settings.showGroupSubtitle}
                  onChange={(next) => onUpdate({showGroupSubtitle: next})}
                />
                <ToggleRow
                  label="滚动家事报道栏"
                  checked={settings.showTicker}
                  onChange={(next) => onUpdate({showTicker: next})}
                />
                <ToggleRow
                  label="空闲时自动隐藏悬浮控制条"
                  description="鼠标静止 3 秒后淡出操作按钮"
                  checked={settings.autoHideControls}
                  onChange={(next) => onUpdate({autoHideControls: next})}
                />
              </section>
            </>
          )}

          {activeTab === 'scroll' && (
            <>
              {/* Play/Pause quick switch */}
              <div
                className="p-4 rounded-lg flex items-center justify-between gap-4"
                style={{backgroundColor: subtleBg, border: `1px solid ${theme.border}`}}
              >
                <div>
                  <div className="text-sm font-semibold">
                    {settings.scrollMode === 'manual'
                      ? '当前为手动浏览模式'
                      : settings.isAutoScrollPaused
                        ? '自动播放已暂停'
                        : '自动播放运行中'}
                  </div>
                  <div className="text-xs mt-0.5" style={{color: theme.textMuted}}>
                    快捷键 Space 可随时暂停或继续
                  </div>
                </div>
                {settings.scrollMode !== 'manual' && (
                  <button
                    type="button"
                    onClick={() => onUpdate({isAutoScrollPaused: !settings.isAutoScrollPaused})}
                    className="px-3.5 py-2 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    style={{backgroundColor: accent, color: theme.accentTextOnFill}}
                  >
                    {settings.isAutoScrollPaused ? (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>恢复</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>暂停</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Scroll mode */}
              <section className="space-y-3">
                <h3 className="text-xs font-medium tracking-wider" style={{color: theme.textMuted}}>
                  滚动与轮播模式
                </h3>
                <div className="space-y-2">
                  {(
                    [
                      {
                        id: 'continuous',
                        label: '平滑循环滚动',
                        desc: '无缝匀速向上滚动，内容不足一屏时保持静止居中',
                      },
                      {
                        id: 'paged',
                        label: '定时分页翻页',
                        desc: '每间隔设定秒数切换下一屏或下一组事工',
                      },
                      {
                        id: 'manual',
                        label: '静止手动浏览',
                        desc: '关闭自动滚动，适合触控屏或鼠标手动查看',
                      },
                    ] as {id: ScrollMode; label: string; desc: string}[]
                  ).map((item) => {
                    const active = settings.scrollMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onUpdate({scrollMode: item.id, isAutoScrollPaused: false})}
                        className="w-full p-3.5 text-left rounded-lg transition-colors cursor-pointer"
                        style={{
                          backgroundColor: active ? subtleBg : 'transparent',
                          border: `1.5px solid ${active ? accent : theme.border}`,
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold" style={{color: theme.textPrimary}}>
                            {item.label}
                          </span>
                          {active && (
                            <span className="text-xs font-medium" style={{color: accent}}>
                              当前模式
                            </span>
                          )}
                        </div>
                        <p className="text-xs mt-1" style={{color: theme.textMuted}}>
                          {item.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Continuous scroll speed */}
              {settings.scrollMode === 'continuous' && (
                <section className="space-y-4 pt-2" style={{borderTop: `1px solid ${theme.border}`}}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">滚动速度</span>
                    <span className="tabular-nums text-sm font-semibold" style={{color: accent}}>
                      {settings.scrollSpeed} px/秒
                    </span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={110}
                    step={2}
                    value={settings.scrollSpeed}
                    onChange={(e) => onUpdate({scrollSpeed: Number(e.target.value)})}
                    className="w-full control-slider"
                    style={{color: accent}}
                  />
                  <div className="grid grid-cols-4 gap-2">
                    {SPEED_PRESETS.map((preset) => {
                      const active = Math.abs(settings.scrollSpeed - preset.value) <= 3;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => onUpdate({scrollSpeed: preset.value})}
                          className="py-1.5 text-xs font-medium rounded-md cursor-pointer"
                          style={{
                            backgroundColor: active ? accent : subtleBg,
                            color: active ? theme.accentTextOnFill : theme.textSecondary,
                          }}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Paged dwell time */}
              {settings.scrollMode === 'paged' && (
                <section className="space-y-3 pt-2" style={{borderTop: `1px solid ${theme.border}`}}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">每页停留时长</span>
                    <span className="tabular-nums text-sm font-semibold" style={{color: accent}}>
                      {settings.pagedIntervalSec} 秒
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={30}
                    step={1}
                    value={settings.pagedIntervalSec}
                    onChange={(e) => onUpdate({pagedIntervalSec: Number(e.target.value)})}
                    className="w-full control-slider"
                    style={{color: accent}}
                  />
                </section>
              )}

              {/* Bottom ticker speed */}
              {settings.showTicker && (
                <section className="space-y-3 pt-2" style={{borderTop: `1px solid ${theme.border}`}}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">公告条周期</span>
                    <span className="tabular-nums text-sm font-medium" style={{color: theme.textSecondary}}>
                      {settings.tickerSpeed} 秒 / 轮
                    </span>
                  </div>
                  <input
                    type="range"
                    min={18}
                    max={90}
                    step={2}
                    value={settings.tickerSpeed}
                    onChange={(e) => onUpdate({tickerSpeed: Number(e.target.value)})}
                    className="w-full control-slider"
                    style={{color: accent}}
                  />
                  <div className="flex justify-between text-[11px]" style={{color: theme.textMuted}}>
                    <span>较快</span>
                    <span>适中</span>
                    <span>舒缓</span>
                  </div>
                </section>
              )}

              <section className="pt-2" style={{borderTop: `1px solid ${theme.border}`}}>
                <ToggleRow
                  label="鼠标悬停时暂停滚动"
                  description="便于会众或同工在大屏前仔细查看姓名"
                  checked={settings.pauseOnHover}
                  onChange={(next) => onUpdate({pauseOnHover: next})}
                />
                <ToggleRow
                  label="滚动区域上下边缘渐隐"
                  checked={settings.showScrollFade}
                  onChange={(next) => onUpdate({showScrollFade: next})}
                />
              </section>
            </>
          )}
        </div>

        {/* Footer reset button */}
        <div
          className="shrink-0 px-6 py-3.5 flex items-center justify-between"
          style={{borderTop: `1px solid ${theme.border}`}}
        >
          <button
            type="button"
            onClick={() => onUpdate({...DEFAULT_SETTINGS, isAutoScrollPaused: false})}
            className="text-xs font-medium flex items-center gap-1.5 cursor-pointer hover:underline"
            style={{color: theme.textMuted}}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>恢复默认显示样式</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md text-xs font-semibold cursor-pointer"
            style={{backgroundColor: accent, color: theme.accentTextOnFill}}
          >
            完成
          </button>
        </div>
      </aside>
    </div>
  );
};
