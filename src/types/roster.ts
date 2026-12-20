export type ThemeId = 'sanctuary-navy' | 'parchment' | 'gallery-white' | 'quiet-forest';

export type LayoutMode = 'grid' | 'list' | 'spotlight';

export type ScrollMode = 'continuous' | 'paged' | 'manual';

export type FontStyle = 'serif' | 'sans';

export type CardCorner = 'sharp' | 'soft' | 'rounded';

export type CardSurfaceStyle = 'bordered' | 'elevated' | 'minimal';

export type RoleStatus = 'confirmed' | 'pending' | 'needed';

export interface MinistryRole {
  id: string;
  title: string;
  leader: string;
  members: string[];
  note: string; // e.g., arrival time or location
  status: RoleStatus;
}

export interface MinistryGroup {
  id: string;
  name: string;
  subtitle?: string;
  roles: MinistryRole[];
}

export interface ServiceSession {
  id: string;
  name: string;
  timeRange: string;
  location: string;
  dateLabel: string; // e.g. "主日" or specific Sunday label
  serviceDate?: string; // ISO date YYYY-MM-DD for automatic 3-day pre-Sunday switching
  sermonTitle?: string;
  speaker?: string;
  groups: MinistryGroup[];
}

export interface ThemePalette {
  id: ThemeId;
  name: string;
  description: string;
  isDark: boolean;
  bg: string;
  surface: string;
  surfaceHover: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  defaultAccent: string;
  accentTextOnFill: string;
  scrimBase: string; // RGB string e.g. "14, 21, 37"
  statusConfirmed: string;
  statusPending: string;
  statusNeeded: string;
}

export interface DisplaySettings {
  themeId: ThemeId;
  customAccent: string | null; // null uses theme defaultAccent
  useBackdropImage: boolean;
  backdropImageUrl: string;
  backdropOpacity: number; // 0 to 0.45
  layoutMode: LayoutMode;
  gridColumns: 2 | 3 | 4;
  spotlightPerPage: 1 | 2 | 3;
  fontStyle: FontStyle;
  fontScale: number; // 0.85 to 1.5
  density: 'compact' | 'comfortable' | 'spacious';
  cardCorner: CardCorner;
  cardSurfaceStyle: CardSurfaceStyle;
  showScripture: boolean;
  showClock: boolean;
  showSermonInfo: boolean;
  showGroupSubtitle: boolean;
  showRoleNotes: boolean;
  showRoleStatus: boolean;
  highlightUnfilled: boolean;
  showScrollFade: boolean;
  showTicker: boolean;
  tickerSpeed: number; // seconds for full cycle (15 - 80, lower = faster)
  scrollMode: ScrollMode;
  scrollSpeed: number; // px per second (8 - 120)
  pauseOnHover: boolean;
  pagedIntervalSec: number; // seconds (4 - 30)
  isAutoScrollPaused: boolean;
  autoHideControls: boolean;
  showHeaderDivider: boolean;
  autoSwitchByDate?: boolean; // Automatically display upcoming Sunday roster 3 days in advance
}

export interface ChurchProfile {
  name: string;
  eventTitle: string;
  scripture: string;
  scriptureRef: string;
  announcements: string[];
}

export interface AppState {
  profile: ChurchProfile;
  sessions: ServiceSession[];
  activeSessionId: string;
  settings: DisplaySettings;
  updatedAt: number;
}
