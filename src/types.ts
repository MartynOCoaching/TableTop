export type MediaKind = 'image' | 'video';

export type DashboardTab = 'promotions' | 'menu' | 'specials' | 'devices' | 'media' | 'google-review' | 'ads' | 'trivia-night';

export type EmulatorMode = 'attract' | 'menu' | 'specials' | 'ad-slot' | 'games';

export type DeviceFrame = 'landscape-10' | 'portrait-8';

export type ScreenStatus = 'active' | 'paused';

export type ScreenOrientation = 'portrait-9-16' | 'landscape-10';

export type AccentTheme = 'amber' | 'emerald' | 'crimson' | 'slate';

export type UserRole = 'client' | 'super_admin';

export type ClientAccountStatus = 'active' | 'onboarding' | 'paused';

export interface VenueProfile {
  clientId?: string;
  name: string;
  tagline: string;
  unitCount: number;
  monthlyBaseFeePerUnit: number;
  accentTheme: AccentTheme;
  lastPublishedAt: string;
}

export interface PromotionSchedule {
  mode: 'always' | 'scheduled';
  startDate?: string; // YYYY-MM-DD
  endDate?: string;   // YYYY-MM-DD
  startTime?: string; // HH:mm
  endTime?: string;   // HH:mm
}

export interface PromotionItem {
  id: string;
  title: string;
  subtitle: string;
  scheduleLabel: string;
  durationSec: number;
  mediaUrl: string;
  mediaKind: MediaKind;
  mediaAssetId?: string;
  active: boolean;
  ctaLabel?: string;
  schedule?: PromotionSchedule;
}

export interface MenuCategory {
  id: string;
  name: string;
}

export interface MenuItemOption {
  id: string;
  label: string;
  price: number;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  categoryIds?: string[];
  name: string;
  description: string;
  price: number;
  options?: MenuItemOption[];
  dietaryNotes: string;
  mediaUrl?: string;
  mediaAssetId?: string;
  available: boolean;
  featured: boolean;
}

export interface DailySpecial {
  id: string;
  title: string;
  description: string;
  specialPrice: number;
  regularPrice?: number;
  windowLabel: string;
  mediaUrl: string;
  mediaKind: MediaKind;
  mediaAssetId?: string;
  active: boolean;
  returnTimerSec?: number;
}

export type AdTargetScope = 'all' | 'selected';

export interface AdminNetworkAd {
  id: string;
  sponsorName: string;
  headline: string;
  bodyCopy: string;
  mediaUrl: string;
  mediaKind: MediaKind;
  durationSec: number;
  categoryTag: string;
  active?: boolean;
  targetScope?: AdTargetScope;
  targetClientIds?: string[];
  createdByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type GameTargetScope = 'all' | 'selected';

export type StoreGameId = 'tic-tac-toe' | 'connect-4' | 'trivia' | 'trivia-night';

export type TriviaCategoryId =
  | 'general-knowledge'
  | 'movies-entertainment'
  | 'sports-recreation'
  | 'music-pop-culture'
  | 'food-drink';

export type TriviaDifficulty = 'easy' | 'medium' | 'hard';
export type TriviaCorrectLetter = 'A' | 'B' | 'C' | 'D';

export interface TriviaQuestion {
  id: string;
  prompt: string;
  answers: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  difficulty: TriviaDifficulty;
}

export interface TriviaQuestionRecord {
  id: string;
  categoryId: TriviaCategoryId;
  question: string;
  answerA: string;
  answerB: string;
  answerC: string;
  answerD: string;
  correctAnswer: TriviaCorrectLetter;
  difficulty: TriviaDifficulty;
  sortOrder: number;
  createdByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TriviaCategory {
  id: TriviaCategoryId;
  number: number;
  title: string;
  description: string;
  questions: TriviaQuestion[];
}

export interface StoreGameRecord {
  id: StoreGameId;
  title: string;
  subtitle: string;
  description: string;
  playersLabel: string;
  enabled: boolean;
  targetScope: GameTargetScope;
  targetClientIds: string[];
  updatedAt?: string;
}

export type PlayerGender = 'male' | 'female' | 'x';
export type PlayerAgeRange =
  | '18-24'
  | '25-30'
  | '31-35'
  | '36-40'
  | '41-45'
  | '46-50'
  | '50+';

export interface TriviaNightPlayer {
  gender: PlayerGender;
  ageRange: PlayerAgeRange;
}

export type TriviaNightCategoryFilter = 'all' | TriviaCategoryId;
export type TriviaNightDifficultyFilter = 'all' | TriviaDifficulty;
export type TriviaNightChallengeStatus = 'scheduled' | 'live' | 'completed';
export type TriviaNightPhase =
  | 'waiting'
  | 'question'
  | 'leaderboard'
  | 'ad-break'
  | 'washroom-break'
  | 'finished';

export interface TriviaNightChallengeConfig {
  title: string;
  categoryId: TriviaNightCategoryFilter;
  difficulty: TriviaNightDifficultyFilter;
  answerTimeSec: number;
  questionCount: number;
  breakAfterQuestions: number;
  breakDurationSec: number;
  startTimeIso: string;
}

export interface TriviaNightChallengeRecord extends TriviaNightChallengeConfig {
  id: string;
  clientId: string;
  createdByUid: string;
  clientContactEmail: string;
  status: TriviaNightChallengeStatus;
  questionIds: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TriviaNightTeamRecord {
  id: string;
  challengeId: string;
  challengeTitle: string;
  clientId: string;
  createdByUid: string;
  clientContactEmail: string;
  teamName: string;
  playerCount: number;
  players: TriviaNightPlayer[];
  deviceId: string;
  deviceName: string;
  score: number;
  correctCount: number;
  answeredCount: number;
  joinedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TriviaNightLeaderboardEntry {
  rank: number;
  teamId: string;
  teamName: string;
  playerCount: number;
  deviceId: string;
  deviceName: string;
  score: number;
  correctCount: number;
  answeredCount: number;
  answeredCurrentQuestion: boolean;
  lastQuestionCorrect: boolean | null;
}

export interface TriviaNightPublicQuestion {
  id: string;
  index: number;
  categoryId: TriviaCategoryId;
  difficulty: TriviaDifficulty;
  prompt: string;
  answers: [string, string, string, string];
}

export interface TriviaNightLiveSnapshot {
  clientId: string;
  serverNowMs: number;
  challenge: {
    id: string;
    title: string;
    categoryId: TriviaNightCategoryFilter;
    difficulty: TriviaNightDifficultyFilter;
    answerTimeSec: number;
    questionCount: number;
    breakAfterQuestions: number;
    breakDurationSec: number;
    startTimeIso: string;
    status: TriviaNightChallengeStatus;
  } | null;
  phase: TriviaNightPhase;
  phaseStartedAtMs: number;
  phaseEndsAtMs: number | null;
  currentQuestionIndex: number;
  totalQuestions: number;
  currentQuestion: TriviaNightPublicQuestion | null;
  revealedCorrectIndex: 0 | 1 | 2 | 3 | null;
  adBreakIndex: number;
  leaderboard: TriviaNightLeaderboardEntry[];
  teamsCount: number;
}

export interface AdMonetizationConfig {
  optedIn: boolean;
  creditPerUnitMonthly: number;
  rotationRatioLabel: string;
  activeSince: string;
}

export interface TabletopDevice {
  id: string;
  name: string;
  locationZone: string;
  orientation: ScreenOrientation;
  pairingCode: string;
  status: ScreenStatus;
  kioskToken?: string;
  pairedAt?: string;
}

export type GoogleReviewSourceMode = 'google_oauth' | 'manual';

export interface GoogleReviewConfig {
  connected: boolean;
  sourceMode: GoogleReviewSourceMode;
  businessName: string;
  placeId: string;
  formattedAddress: string;
  reviewUrl: string;
  connectedGoogleEmail: string;
  headline: string;
  subheadline: string;
  posterMediaUrl: string;
  posterMediaAssetId: string;
  linkedPromotionId: string;
  updatedAt: string;
}

export interface PortalState {
  venue: VenueProfile;
  devices: TabletopDevice[];
  promotions: PromotionItem[];
  categories: MenuCategory[];
  menuItems: MenuItem[];
  specials: DailySpecial[];
  googleReview?: GoogleReviewConfig;
  adMonetization: AdMonetizationConfig;
}

export interface ClientAccount {
  id: string;
  businessName: string;
  tagline?: string;
  contactEmail: string;
  ownerUid?: string;
  accentTheme?: AccentTheme;
  status: ClientAccountStatus;
  activeUnits: number;
  monthlyBaseFeePerUnit?: number;
  monthlySubscriptionFee: number;
  monthlyCredit: number;
  totalMonthlyBill: number;
  adProgramOptedIn: boolean;
  creditPerUnitMonthly: number;
  rotationRatioLabel?: string;
  adActiveSince?: string;
  lastPublishedAt?: string;
  googleReview?: GoogleReviewConfig;
  publicDisplayKey?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PromotionRecord {
  id: string;
  clientId: string;
  createdByUid: string;
  clientContactEmail: string;
  sortOrder: number;
  title: string;
  scheduleLabel: string;
  subtitle: string;
  ctaLabel: string;
  durationSec: number;
  mediaUrl: string;
  mediaKind: MediaKind;
  mediaAssetId: string;
  active: boolean;
  scheduleMode: 'always' | 'scheduled';
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MenuCategoryRecord {
  id: string;
  clientId: string;
  createdByUid: string;
  clientContactEmail: string;
  name: string;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MenuItemRecord {
  id: string;
  clientId: string;
  createdByUid: string;
  clientContactEmail: string;
  categoryId: string;
  categoryName: string;
  categoryIds?: string[];
  categoryNames?: string[];
  name: string;
  description: string;
  dietaryNotes: string;
  price: number;
  options?: MenuItemOption[];
  mediaUrl: string;
  mediaAssetId: string;
  available: boolean;
  featured: boolean;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DailySpecialRecord {
  id: string;
  clientId: string;
  createdByUid: string;
  clientContactEmail: string;
  title: string;
  windowLabel: string;
  description: string;
  specialPrice: number;
  regularPrice: number;
  mediaUrl: string;
  mediaKind: MediaKind;
  mediaAssetId: string;
  active: boolean;
  sortOrder: number;
  returnTimerSec?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MediaAssetRecord {
  id: string;
  clientId: string;
  createdByUid: string;
  clientContactEmail: string;
  url: string;
  kind: MediaKind;
  sourceType: 'promotion' | 'menu' | 'special';
  sourceId: string;
  label: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DeviceScreenRecord {
  id: string;
  clientId: string;
  createdByUid: string;
  clientContactEmail: string;
  name: string;
  locationZone: string;
  orientation: ScreenOrientation;
  pairingCode: string;
  status: ScreenStatus;
  kioskToken?: string;
  pairedAt?: string;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClientPortalTablesBundle {
  account: ClientAccount;
  devices: DeviceScreenRecord[];
  promotions: PromotionRecord[];
  categories: MenuCategoryRecord[];
  menuItems: MenuItemRecord[];
  specials: DailySpecialRecord[];
  mediaAssets: MediaAssetRecord[];
}

export interface AdminInvite {
  email: string;
  note?: string;
  grantedBy: string;
  createdAt?: unknown;
}

export interface PublicGoogleReviewDisplay {
  connected: boolean;
  businessName: string;
  formattedAddress: string;
  reviewUrl: string;
  headline: string;
  subheadline: string;
  posterMediaUrl: string;
  posterMediaAssetId: string;
  linkedPromotionId: string;
  updatedAt: string;
}

export interface KioskLinkRecord {
  kioskToken: string;
  clientId: string;
  displayKey: string;
  deviceId: string;
  deviceName: string;
  locationZone: string;
  orientation: ScreenOrientation;
  status: ScreenStatus;
  createdByUid: string;
  clientContactEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KioskDisplayRecord {
  displayKey: string;
  clientId: string;
  createdByUid: string;
  venueName: string;
  venueTagline: string;
  accentTheme: AccentTheme;
  adProgramOptedIn: boolean;
  creditPerUnitMonthly: number;
  rotationRatioLabel: string;
  adActiveSince: string;
  lastPublishedAt: string;
  promotions: PromotionItem[];
  categories: MenuCategory[];
  menuItems: MenuItem[];
  specials: DailySpecial[];
  googleReview?: PublicGoogleReviewDisplay;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KioskBinding {
  kioskToken: string;
  displayKey: string;
  clientId: string;
  deviceId: string;
  deviceName: string;
  locationZone: string;
  orientation: ScreenOrientation;
  venueName: string;
}

