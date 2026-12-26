import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Box,
  Check,
  ChevronDown,
  Copy,
  Database,
  Download,
  Eye,
  Heart,
  KeyRound,
  Link2,
  Lock,
  MapPin,
  Minus,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Ticket,
  Trash2,
  Upload,
  UserPlus,
  Utensils,
  Wrench,
  X,
} from 'lucide-react';
import { EmailInvitePanel } from '../components/EmailInvitePanel';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { QrCodeBox } from '../components/QrCodeBox';
import { SortControl, type SortOption } from '../components/SortControl';
import { SubTabBar, type SubTabItem } from '../components/SubTabBar';
import type { InviteAuthUser } from '../lib/inviteClient';
import {
  api,
  type AccountSummaryResponse,
  type AuditLogEntry,
  type AuthUser,
  type InvitationRecord,
  type PasswordResetLinkResponse,
  type ReweMarketOption,
  type SystemStatusResponse,
  type TotpSetupResponse,
  type TotpStatus,
} from '../lib/api';
import {
  DEFAULT_PRIVACY_PREFERENCES,
  buildExpensesCsv,
  buildInventoryCsv,
  downloadTextFile,
} from '../lib/analytics';
import {
  createVerifiedBackupEnvelope,
  loadLastBackupMeta,
  verifyBackupPayload,
  type VerifiedBackupMeta,
} from '../lib/backupVerify';
import {
  DEFAULT_EXPIRY_NOTIFICATIONS,
  getNotificationPermission,
  requestNotificationPermission,
  sendBrowserNotification,
} from '../lib/notifications';
import {
  CHEESE_FAVORITE_OPTIONS,
  COOKING_STYLE_OPTIONS,
  DIETARY_TAG_OPTIONS,
  DISHWASHING_TOLERANCE_OPTIONS,
  DISPLAY_FIELD_LABELS,
  DISPLAY_PRESETS,
  EQUIPMENT_GROUPS,
  MILK_FAVORITE_OPTIONS,
  MORNING_HABIT_OPTIONS,
  NUTRITION_FOCUS_OPTIONS,
  OCCASION_CONTEXT_OPTIONS,
  OCCASION_RULE_PRESETS,
  PREFERRED_FOOD_GROUPS,
  QUICK_CUISINES,
  QUICK_STORES,
  REGIONAL_CUISINE_OPTIONS,
  SKILL_LEVEL_OPTIONS,
  SPICE_LEVEL_OPTIONS,
  STAPLE_GROUP_META,
  STORE_GROUPS,
  THEME_OPTIONS,
  inferStapleGroup,
  mergeDisplayPreferences,
} from '../lib/catalogs';
import {
  DIET_OPTIONS,
  STORE_CATALOG,
  clearDeviceCaches,
  detectAldiRegion,
  formatLocationHint,
  measureDeviceStorageKb,
} from '../lib/domain';
import {
  CONTAINER_PRESETS,
  COOKING_RHYTHM_LABELS,
  DEFAULT_CONTAINERS,
  DEFAULT_STOCK_UP_STRATEGY,
  DEFAULT_STORAGE_PROFILE,
  GERMAN_FEDERAL_STATES,
  STORAGE_TIER_LABELS,
  resolveGermanFederalState,
} from '../lib/plannerLogic';
import { clearLazyPhotoCache } from '../lib/productPhotoFinder';
import { getStorePlaceMeta } from '../lib/smartPlanner';
import { addDaysIso } from '../lib/tasteLearning';
import type {
  AldiRegion,
  ApplianceProfile,
  GermanFederalState,
  AppState,
  CookingRhythm,
  DishwashingTolerance,
  DisplayDensity,
  DisplayPreferences,
  ExcludedRule,
  InventoryCategory,
  MobileStartTab,
  MorningHabit,
  NutritionFocus,
  OccasionPreferenceRule,
  PrivacyPreferences,
  ScopeMode,
  SkillLevel,
  SortDirection,
  SpiceLevel,
  StapleBuyStrategy,
  StapleGroup,
  StapleRule,
  StockUpMode,
  StorageContainer,
  StorageProfile,
  UserPreferences,
} from '../lib/types';

type SettingsSubTab = 'display' | 'cooking' | 'storage' | 'stores' | 'privacy' | 'system';
type DisplaySectionKey = Exclude<keyof DisplayPreferences, 'density'>;
type RuleSortKey = 'name' | 'mode' | 'param';
type UserSortKey = 'displayName' | 'username' | 'role' | 'isActive';

const DISPLAY_SECTION_TITLES: Record<DisplaySectionKey, string> = {
  inventory: 'Vorrat',
  offers: 'Angebote',
  cooking: 'Kochen',
  planner: 'Wochenplan & Einkauf',
  budget: 'Budget',
  inbox: 'Inbox & Scan',
};

const DENSITY_OPTIONS: Array<{ key: DisplayDensity; label: string; hint: string }> = [
  { key: 'minimal', label: 'Minimal', hint: 'Nur das Wichtigste' },
  { key: 'standard', label: 'Standard', hint: 'Ausgewogen & ruhig' },
  { key: 'detailed', label: 'Alle Details', hint: 'Sämtliche Metadaten' },
];

const RULE_SORT_OPTIONS: Array<SortOption<RuleSortKey>> = [
  { value: 'name', label: 'Begriff' },
  { value: 'mode', label: 'Modus' },
  { value: 'param', label: 'Wert / Datum' },
];

const USER_SORT_OPTIONS: Array<SortOption<UserSortKey>> = [
  { value: 'displayName', label: 'Name' },
  { value: 'username', label: 'Benutzername' },
  { value: 'role', label: 'Rolle' },
  { value: 'isActive', label: 'Status' },
];

interface SettingsTabProps {
  preferences: UserPreferences;
  equipment: Record<string, boolean>;
  appliances?: ApplianceProfile[];
  excludedRules: ExcludedRule[];
  stapleRules?: StapleRule[];
  fullState?: AppState;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onToggleEquipment: (name: string) => void;
  onSetEquipmentItems?: (patch: Record<string, boolean>) => void;
  onDeleteAppliance?: (id: string) => void;
  onSwitchToMobile?: () => void;
  onAddExcluded: (rule: Omit<ExcludedRule, 'id'>) => void;
  onDeleteExcluded: (id: string) => void;
  onUpdateStapleRules?: (next: StapleRule[]) => void;
  onImportStateJson?: (incoming: Partial<AppState>) => void;
  onPurgeOldReceipts?: (olderThanDays: number) => number;
  onClearCookedHistory?: () => void;
  onClearSavingsLog?: () => void;
  onResetTasteMemory?: () => void;
  onResetHistoryKeepInventory?: (opts?: { clearOffers?: boolean }) => Promise<void> | void;
  onResetDemoData: () => void;
  budgetTestMode?: boolean;
  onEnterBudgetTestMode?: () => void;
  onResetBudgetTestMode?: () => void;
  onExitBudgetTestMode?: () => void;
  serverMode?: boolean;
  currentUser?: AuthUser | null;
  syncConnected?: boolean;
  linkedDeviceCount?: number;
  onOpenLinkedDevices?: () => void;
  onOpenIntroSetup?: () => void;
  onAccountDeleted?: () => void;
  inviteAuthToken?: string | null;
  inviteUser?: InviteAuthUser | null;
  inviteInitialEmail?: string;
  onInviteAuthChange?: (token: string | null, user: InviteAuthUser | null) => void;
  onOpenAdminTab?: () => void;
  initialSubTab?: SettingsSubTab;
}

export const SettingsTab: React.FC<SettingsTabProps> = memo(({
  preferences,
  equipment,
  appliances = [],
  excludedRules,
  stapleRules = [],
  fullState,
  onUpdatePreferences,
  onToggleEquipment,
  onSetEquipmentItems,
  onDeleteAppliance,
  onSwitchToMobile,
  onAddExcluded,
  onDeleteExcluded,
  onUpdateStapleRules,
  onImportStateJson,
  onPurgeOldReceipts,
  onClearCookedHistory,
  onClearSavingsLog,
  onResetTasteMemory,
  onResetHistoryKeepInventory,
  onResetDemoData,
  budgetTestMode = false,
  onEnterBudgetTestMode,
  onResetBudgetTestMode,
  onExitBudgetTestMode,
  serverMode = false,
  currentUser = null,
  syncConnected = false,
  linkedDeviceCount = 0,
  onOpenLinkedDevices,
  onOpenIntroSetup,
  onAccountDeleted,
  inviteAuthToken = null,
  inviteUser = null,
  inviteInitialEmail = '',
  onInviteAuthChange,
  onOpenAdminTab,
  initialSubTab,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<SettingsSubTab>(initialSubTab ?? 'display');
  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);
  const [term, setTerm] = useState('');
  const [mode, setMode] = useState<ExcludedRule['mode']>('never');
  const [param, setParam] = useState('');
  const [stapleName, setStapleName] = useState('');
  const [stapleMinQty, setStapleMinQty] = useState(1);
  const [stapleAmount, setStapleAmount] = useState('1 Stk.');
  const [stapleCat, setStapleCat] = useState<InventoryCategory>('Trocken & Konserven');
  const [stapleStore, setStapleStore] = useState('');
  const [stapleGroup, setStapleGroup] = useState<StapleGroup>('kueche');
  const [stapleVariant, setStapleVariant] = useState('');
  const [stapleBuyStrategy, setStapleBuyStrategy] = useState<StapleBuyStrategy>('only_offer');
  const [stapleLiked, setStapleLiked] = useState(false);
  const [customInvCatDraft, setCustomInvCatDraft] = useState('');
  const [dataMsg, setDataMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const verifyInputRef = useRef<HTMLInputElement | null>(null);
  const [lastBackupMeta, setLastBackupMeta] = useState<VerifiedBackupMeta | null>(() =>
    loadLastBackupMeta()
  );
  const [vpnMode, setVpnMode] = useState<'tailscale' | 'wireguard'>('tailscale');
  const [vpnCopied, setVpnCopied] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [notifStatusMsg, setNotifStatusMsg] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [newBoxLabel, setNewBoxLabel] = useState('');
  const [newBoxVol, setNewBoxVol] = useState(500);
  const [newBoxCount, setNewBoxCount] = useState(2);

  const containers = preferences.containers?.length ? preferences.containers : DEFAULT_CONTAINERS;
  const storageProfile = preferences.storageProfile ?? DEFAULT_STORAGE_PROFILE;
  const stockUpStrategy = preferences.stockUpStrategy ?? DEFAULT_STOCK_UP_STRATEGY;
  const cookingRhythm = preferences.cookingRhythm ?? 'batch';

  function updateContainer(id: string, patch: Partial<StorageContainer>) {
    onUpdatePreferences({
      containers: containers.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  }

  function removeContainer(id: string) {
    const next = containers.filter((c) => c.id !== id);
    if (next.length > 0) onUpdatePreferences({ containers: next });
  }

  function handleAddContainer(e: React.FormEvent) {
    e.preventDefault();
    const vol = Math.max(50, Math.min(10000, Math.round(newBoxVol || 500)));
    const count = Math.max(1, Math.min(100, Math.round(newBoxCount || 1)));
    const label = newBoxLabel.trim() || `Dose ${vol} ml`;
    onUpdatePreferences({
      containers: [
        ...containers,
        {
          id: `box-${vol}-${Date.now().toString(36)}`,
          label,
          volumeMl: vol,
          count,
          freezerSafe: true,
          microwaveSafe: true,
          leakProof: true,
          ovenSafe: false,
        },
      ],
    });
    setNewBoxLabel('');
  }

  // Sorting for rules and admin user list
  const [ruleSort, setRuleSort] = useState<RuleSortKey>('name');
  const [ruleSortDir, setRuleSortDir] = useState<SortDirection>('asc');
  const [userSort, setUserSort] = useState<UserSortKey>('displayName');
  const [userSortDir, setUserSortDir] = useState<SortDirection>('asc');

  // Password change (server mode)
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  // Admin account management (server mode + admin role only)
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplay, setNewDisplay] = useState('');
  const [newUserPw, setNewUserPw] = useState('');
  const [newUserRole, setNewUserRole] = useState<'member' | 'admin'>('member');
  const [resetDrafts, setResetDrafts] = useState<Record<number, string>>({});
  const [adminMsg, setAdminMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Admin invitation management (server mode + admin role only)
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [inviteLabel, setInviteLabel] = useState('');
  const [inviteRole, setInviteRole] = useState<'member' | 'admin'>('member');
  const [inviteExpiresHours, setInviteExpiresHours] = useState(72);
  const [inviteMaxUses, setInviteMaxUses] = useState(1);
  const [createdInvite, setCreatedInvite] = useState<{ url: string; token: string; label: string } | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteMsg, setInviteMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Two-Factor Auth (2FA / TOTP)
  const [totpStatus, setTotpStatus] = useState<TotpStatus | null>(null);
  const [totpSetup, setTotpSetup] = useState<TotpSetupResponse | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [totpRecoveryCodes, setTotpRecoveryCodes] = useState<string[] | null>(null);
  const [recoveryCopied, setRecoveryCopied] = useState(false);
  const [totpDisablePw, setTotpDisablePw] = useState('');
  const [totpDisableCode, setTotpDisableCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpMsg, setTotpMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Admin password reset link & GDPR account deletion
  const [createdResetLink, setCreatedResetLink] = useState<{ url: string; username: string; expiresAt: string } | null>(null);
  const [resetLinkCopied, setResetLinkCopied] = useState(false);
  const [accountExportBusy, setAccountExportBusy] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteAccountPw, setDeleteAccountPw] = useState('');
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const [deleteAccountMsg, setDeleteAccountMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Local server status (admin only), member account summary & local device storage summary
  const [sysStatus, setSysStatus] = useState<SystemStatusResponse | null>(null);
  const [accountSummary, setAccountSummary] = useState<AccountSummaryResponse | null>(null);
  const [sysRefreshing, setSysRefreshing] = useState(false);
  const [extendedAuditLogs, setExtendedAuditLogs] = useState<AuditLogEntry[] | null>(null);
  const [auditBusy, setAuditBusy] = useState(false);
  const [storageSummary, setStorageSummary] = useState(() => measureDeviceStorageKb());

  // Location & store selection
  const [plzBusy, setPlzBusy] = useState(false);
  const [plzMsg, setPlzMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reweMarkets, setReweMarkets] = useState<ReweMarketOption[]>([]);
  const [customStoreDraft, setCustomStoreDraft] = useState('');
  const [storeSearch, setStoreSearch] = useState('');
  const [marketsOpen, setMarketsOpen] = useState(false);

  // Custom drafts for expanded preferences & cookware
  const [customFoodDraft, setCustomFoodDraft] = useState('');
  const [customTagDraft, setCustomTagDraft] = useState('');
  const [occProductDraft, setOccProductDraft] = useState('');
  const [occContextDraft, setOccContextDraft] = useState<string>(OCCASION_CONTEXT_OPTIONS[0] ?? 'Nudelgerichte');
  const [equipSearch, setEquipSearch] = useState('');
  const [customEquipDraft, setCustomEquipDraft] = useState('');

  const display = useMemo(() => mergeDisplayPreferences(preferences.display), [preferences.display]);
  const cookingStyles = preferences.cookingStyles ?? [];
  const dietaryTags = preferences.dietaryTags ?? [];
  const preferredFoods = preferences.preferredFoods ?? [];
  const favoriteDairyMilk = preferences.favoriteDairyMilk ?? [];
  const favoriteCheeses = preferences.favoriteCheeses ?? [];
  const occasionRules = preferences.occasionRules ?? [];
  const customTags = preferences.customTags ?? [];

  const catalogSet = useMemo(() => new Set<string>(STORE_CATALOG), []);
  const quickStoreSet = useMemo(() => new Set<string>(QUICK_STORES), []);
  const primaryStores = useMemo(
    () => [
      ...QUICK_STORES,
      ...preferences.selectedStores.filter((s) => catalogSet.has(s) && !quickStoreSet.has(s)),
    ],
    [preferences.selectedStores, catalogSet, quickStoreSet]
  );
  const customStores = useMemo(
    () => preferences.selectedStores.filter((s) => !catalogSet.has(s)),
    [preferences.selectedStores, catalogSet]
  );
  const extraStoreCount = STORE_CATALOG.length - QUICK_STORES.length;

  const visibleQuickCuisines = useMemo(
    () => Array.from(new Set([...QUICK_CUISINES, ...preferences.cuisines])),
    [preferences.cuisines]
  );

  const groupedEquipmentSet = useMemo(
    () => new Set<string>(EQUIPMENT_GROUPS.flatMap((g) => g.items)),
    []
  );
  const customEquipmentKeys = useMemo(
    () => Object.keys(equipment).filter((k) => !groupedEquipmentSet.has(k)),
    [equipment, groupedEquipmentSet]
  );
  const equipmentTotal = Object.keys(equipment).length;
  const equipmentActive = Object.values(equipment).filter(Boolean).length;

  const sortedRules = useMemo(() => {
    const factor = ruleSortDir === 'asc' ? 1 : -1;
    return [...excludedRules].sort((a, b) => {
      let cmp = 0;
      if (ruleSort === 'mode') {
        cmp = a.mode.localeCompare(b.mode, 'de');
      } else if (ruleSort === 'param') {
        const pa = a.mode === 'snooze' ? (a.snoozeUntil ?? '') : a.mode === 'max_per_week' ? String(a.maxPerWeek ?? 0).padStart(4, '0') : '';
        const pb = b.mode === 'snooze' ? (b.snoozeUntil ?? '') : b.mode === 'max_per_week' ? String(b.maxPerWeek ?? 0).padStart(4, '0') : '';
        cmp = pa.localeCompare(pb, 'de');
      } else {
        cmp = a.itemName.localeCompare(b.itemName, 'de');
      }
      return cmp * factor || a.itemName.localeCompare(b.itemName, 'de');
    });
  }, [excludedRules, ruleSort, ruleSortDir]);

  const sortedUsers = useMemo(() => {
    const factor = userSortDir === 'asc' ? 1 : -1;
    return [...users].sort((a, b) => {
      let cmp = 0;
      if (userSort === 'username') cmp = a.username.localeCompare(b.username, 'de');
      else if (userSort === 'role') cmp = a.role.localeCompare(b.role, 'de');
      else if (userSort === 'isActive') cmp = Number(b.isActive) - Number(a.isActive);
      else cmp = (a.displayName || a.username).localeCompare(b.displayName || b.username, 'de');
      return cmp * factor || a.username.localeCompare(b.username, 'de');
    });
  }, [users, userSort, userSortDir]);

  const isAdmin = serverMode && currentUser?.role === 'admin';

  useEffect(() => {
    if (!serverMode || !currentUser || currentUser.role !== 'admin') {
      setSysStatus(null);
      return;
    }
    let cancelled = false;
    api
      .getSystemStatus()
      .then((s) => {
        if (!cancelled) setSysStatus(s);
      })
      .catch(() => {
        // Silent fallback if temporarily unavailable
      });
    api
      .listUsers()
      .then((res) => {
        if (!cancelled) setUsers(res.users);
      })
      .catch(() => {
        // Ignore
      });
    api
      .listInvitations()
      .then((res) => {
        if (!cancelled) setInvitations(res.invitations);
      })
      .catch(() => {
        // Ignore
      });
    return () => {
      cancelled = true;
    };
  }, [serverMode, currentUser]);

  useEffect(() => {
    if (!serverMode || !currentUser) {
      setTotpStatus(null);
      setAccountSummary(null);
      return;
    }
    let cancelled = false;
    api
      .getAccountSummary()
      .then((summary) => {
        if (!cancelled) {
          setAccountSummary(summary);
          if (summary.totp) setTotpStatus(summary.totp);
        }
      })
      .catch(() => {
        // Fallback to direct TOTP status endpoint if summary is unavailable
        api
          .getTotpStatus()
          .then((st) => {
            if (!cancelled) setTotpStatus(st);
          })
          .catch(() => {
            // Ignore
          });
      });
    return () => {
      cancelled = true;
    };
  }, [serverMode, currentUser]);

  async function refreshUsers() {
    const res = await api.listUsers();
    setUsers(res.users);
  }

  async function refreshSystemStatus() {
    setSysRefreshing(true);
    try {
      const s = await api.getSystemStatus();
      setSysStatus(s);
      if (extendedAuditLogs !== null) {
        const logsRes = await api.getAuditLogs(100);
        setExtendedAuditLogs(logsRes.logs);
      }
    } catch {
      // Keep previous diagnosis snapshot if refresh fails temporarily
    } finally {
      setSysRefreshing(false);
    }
  }

  async function handleLoadExtendedAuditLogs() {
    setAuditBusy(true);
    try {
      const res = await api.getAuditLogs(100);
      setExtendedAuditLogs(res.logs);
    } catch {
      // Keep compact auditRecent fallback
    } finally {
      setAuditBusy(false);
    }
  }

  async function refreshInvitations() {
    const res = await api.listInvitations();
    setInvitations(res.invitations);
  }

  async function handleCreateInvitation(e: React.FormEvent) {
    e.preventDefault();
    setInviteMsg(null);
    setInviteCopied(false);
    try {
      const res = await api.createInvitation({
        invitedLabel: inviteLabel.trim(),
        role: inviteRole,
        expiresHours: inviteExpiresHours,
        maxUses: inviteMaxUses,
      });
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      setCreatedInvite({
        url: `${origin}${res.invitePath}`,
        token: res.token,
        label: res.invitation.invitedLabel,
      });
      setInviteLabel('');
      setInviteRole('member');
      await refreshInvitations();
      setInviteMsg({ ok: true, text: 'Einladungslink erstellt (nur einmal sichtbar — bitte jetzt kopieren).' });
    } catch (err) {
      setInviteMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Einladung konnte nicht erstellt werden.',
      });
    }
  }

  async function handleRevokeInvitation(inv: InvitationRecord) {
    setInviteMsg(null);
    try {
      await api.revokeInvitation(inv.id);
      await refreshInvitations();
      setInviteMsg({ ok: true, text: `Einladung (${inv.codeHint}) widerrufen.` });
    } catch (err) {
      setInviteMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Widerruf fehlgeschlagen.',
      });
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    if (newPw.length < 10) {
      setPwMsg({ ok: false, text: 'Neues Passwort muss mindestens 10 Zeichen lang sein.' });
      return;
    }
    setPwBusy(true);
    try {
      await api.changePassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      setPwMsg({ ok: true, text: 'Passwort aktualisiert. Andere Sitzungen wurden abgemeldet.' });
    } catch (err) {
      setPwMsg({ ok: false, text: err instanceof Error ? err.message : 'Passwortänderung fehlgeschlagen.' });
    } finally {
      setPwBusy(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setAdminMsg(null);
    try {
      const res = await api.createUser(newUsername.trim().toLowerCase(), newUserPw, newDisplay.trim(), newUserRole);
      setNewUsername('');
      setNewDisplay('');
      setNewUserPw('');
      setNewUserRole('member');
      await refreshUsers();
      setAdminMsg({ ok: true, text: `Konto @${res.user.username} wurde angelegt.` });
    } catch (err) {
      setAdminMsg({ ok: false, text: err instanceof Error ? err.message : 'Konto konnte nicht angelegt werden.' });
    }
  }

  async function handleToggleUser(u: AuthUser) {
    setAdminMsg(null);
    try {
      await api.setUserActive(u.id, !u.isActive);
      await refreshUsers();
      setAdminMsg({ ok: true, text: `@${u.username} wurde ${u.isActive ? 'deaktiviert' : 'aktiviert'}.` });
    } catch (err) {
      setAdminMsg({ ok: false, text: err instanceof Error ? err.message : 'Statusänderung fehlgeschlagen.' });
    }
  }

  async function handleResetUserPw(u: AuthUser) {
    const pw = resetDrafts[u.id] || '';
    if (pw.length < 10) {
      setAdminMsg({ ok: false, text: 'Neues Passwort muss mindestens 10 Zeichen lang sein.' });
      return;
    }
    setAdminMsg(null);
    try {
      await api.resetUserPassword(u.id, pw);
      setResetDrafts((prev) => ({ ...prev, [u.id]: '' }));
      setAdminMsg({ ok: true, text: `Passwort für @${u.username} zurückgesetzt (Sitzungen abgemeldet).` });
    } catch (err) {
      setAdminMsg({ ok: false, text: err instanceof Error ? err.message : 'Zurücksetzen fehlgeschlagen.' });
    }
  }

  async function handleCreateResetLink(u: AuthUser) {
    setAdminMsg(null);
    setResetLinkCopied(false);
    try {
      const res: PasswordResetLinkResponse = await api.createUserResetLink(u.id);
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      setCreatedResetLink({
        url: `${origin}${res.resetPath}`,
        username: res.username,
        expiresAt: res.expiresAt,
      });
      setAdminMsg({
        ok: true,
        text: `Einmaliger Reset-Link für @${res.username} erstellt (24 h gültig, bitte jetzt kopieren).`,
      });
    } catch (err) {
      setAdminMsg({ ok: false, text: err instanceof Error ? err.message : 'Reset-Link konnte nicht erstellt werden.' });
    }
  }

  async function handleStartTotpSetup() {
    setTotpMsg(null);
    setTotpBusy(true);
    setTotpRecoveryCodes(null);
    try {
      const res = await api.setupTotp();
      setTotpSetup(res);
      setTotpVerifyCode('');
      setTotpStatus((prev) => ({
        enabled: prev?.enabled ?? false,
        pendingSetup: true,
        recoveryCodesRemaining: prev?.recoveryCodesRemaining ?? 0,
        enabledAt: prev?.enabledAt ?? '',
      }));
    } catch (err) {
      setTotpMsg({ ok: false, text: err instanceof Error ? err.message : '2FA-Einrichtung fehlgeschlagen.' });
    } finally {
      setTotpBusy(false);
    }
  }

  async function handleEnableTotp(e: React.FormEvent) {
    e.preventDefault();
    setTotpMsg(null);
    setTotpBusy(true);
    try {
      const res = await api.enableTotp(totpVerifyCode.trim());
      setTotpRecoveryCodes(res.recoveryCodes);
      setTotpSetup(null);
      setTotpVerifyCode('');
      const st = await api.getTotpStatus();
      setTotpStatus(st);
      setTotpMsg({
        ok: true,
        text: 'Zwei-Faktor-Schutz aktiviert. Bitte speichere die Wiederherstellungscodes sicher ab.',
      });
    } catch (err) {
      setTotpMsg({ ok: false, text: err instanceof Error ? err.message : 'Bestätigung fehlgeschlagen.' });
    } finally {
      setTotpBusy(false);
    }
  }

  async function handleDisableTotp(e: React.FormEvent) {
    e.preventDefault();
    setTotpMsg(null);
    setTotpBusy(true);
    try {
      await api.disableTotp(totpDisablePw, totpDisableCode.trim());
      setTotpDisablePw('');
      setTotpDisableCode('');
      setTotpRecoveryCodes(null);
      const st = await api.getTotpStatus();
      setTotpStatus(st);
      setTotpMsg({ ok: true, text: 'Zwei-Faktor-Schutz wurde deaktiviert.' });
    } catch (err) {
      setTotpMsg({ ok: false, text: err instanceof Error ? err.message : 'Deaktivierung fehlgeschlagen.' });
    } finally {
      setTotpBusy(false);
    }
  }

  async function handleServerAccountExport() {
    setDataMsg(null);
    setAccountExportBusy(true);
    try {
      const data = await api.exportAccountData();
      const stamp = new Date().toISOString().slice(0, 10);
      const userSlug = currentUser?.username || 'konto';
      downloadTextFile(
        `sparkueche-konto-${userSlug}-${stamp}.json`,
        JSON.stringify(data, null, 2),
        'application/json;charset=utf-8'
      );
      setDataMsg({
        ok: true,
        text: 'DSGVO-Kontoexport heruntergeladen (mit SHA-256 Prüfsumme, ohne Passwort-Hashes).',
      });
    } catch (err) {
      setDataMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Server-Export fehlgeschlagen.',
      });
    } finally {
      setAccountExportBusy(false);
    }
  }

  async function handleDeleteServerAccount(e: React.FormEvent) {
    e.preventDefault();
    setDeleteAccountMsg(null);
    if (!deleteAccountPw) {
      setDeleteAccountMsg({ ok: false, text: 'Bitte aktuelles Passwort eingeben.' });
      return;
    }
    setDeleteAccountBusy(true);
    try {
      await api.deleteAccount(deleteAccountPw);
      setDeleteAccountPw('');
      setDeleteConfirmOpen(false);
      onAccountDeleted?.();
    } catch (err) {
      setDeleteAccountMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Kontolöschung fehlgeschlagen.',
      });
    } finally {
      setDeleteAccountBusy(false);
    }
  }

  async function handleDownloadBundle() {
    setDownloadError('');
    setDownloading(true);
    try {
      const res = await fetch('/sparkueche-server.bin', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (bytes.length < 50_000 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
        throw new Error('Unerwartetes Dateiformat — bitte direkt in der App-Vorschau laden.');
      }
      const blob = new Blob([bytes], { type: 'application/gzip' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'sparkueche-server.tar.gz';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download fehlgeschlagen.');
    } finally {
      setDownloading(false);
    }
  }

  function toggleStringInList(list: string[], value: string, minLength = 0): string[] {
    const exists = list.includes(value);
    const next = exists ? list.filter((item) => item !== value) : [...list, value];
    return next.length >= minLength ? next : list;
  }

  function swapAldiInStores(stores: string[], region: AldiRegion): string[] {
    const other: AldiRegion = region === 'Aldi Süd' ? 'Aldi Nord' : 'Aldi Süd';
    const hasOther = stores.includes(other);
    const hasTarget = stores.includes(region);
    if (!hasOther) return stores;
    return stores.flatMap((s) => (s === other ? (hasTarget ? [] : [region]) : [s]));
  }

  async function handleLookupPlz() {
    const plz = (preferences.postalCode || '').trim();
    if (!/^\d{5}$/.test(plz)) {
      setPlzMsg({ ok: false, text: 'Bitte eine gültige 5-stellige deutsche PLZ eingeben.' });
      return;
    }
    setPlzMsg(null);
    const localOnly = Boolean(preferences.privacy?.localOnlyStrict);
    if (!serverMode && localOnly) {
      const region = detectAldiRegion(plz);
      const nextStores = swapAldiInStores(preferences.selectedStores, region);
      onUpdatePreferences({
        postalCode: plz,
        aldiRegion: region,
        selectedStores: nextStores,
        locationHint: formatLocationHint(plz, preferences.city, preferences.nearbyAreas, region),
      });
      setPlzMsg({
        ok: true,
        text: `Strikter Lokalmodus: ${region} lokal erkannt. Für automatische Ortssuche „Strikten Lokalmodus“ unter Privatsphäre deaktivieren.`,
      });
      return;
    }
    setPlzBusy(true);
    try {
      const res = await api.lookupLocation(plz);
      const nextCity = res.city || preferences.city;
      const nextStores = swapAldiInStores(preferences.selectedStores, res.aldiRegion);
      const detectedState = resolveGermanFederalState(res.state);
      setReweMarkets(res.reweMarkets || []);
      onUpdatePreferences({
        postalCode: res.postalCode,
        city: nextCity,
        aldiRegion: res.aldiRegion,
        ...(detectedState ? { federalState: detectedState } : {}),
        selectedStores: nextStores,
        locationHint: formatLocationHint(res.postalCode, nextCity, preferences.nearbyAreas, res.aldiRegion),
      });
      const marketHint =
        res.reweMarkets && res.reweMarkets.length > 0
          ? ` · ${res.reweMarkets.length} REWE-Markt/Märkte gefunden`
          : '';
      setPlzMsg({
        ok: true,
        text: `${res.postalCode} ${nextCity}${res.state ? ` (${res.state})` : ''} · ${res.aldiRegion}${marketHint}.`,
      });
    } catch (err) {
      if (!serverMode) {
        const region = detectAldiRegion(plz);
        const nextStores = swapAldiInStores(preferences.selectedStores, region);
        onUpdatePreferences({
          postalCode: plz,
          aldiRegion: region,
          selectedStores: nextStores,
          locationHint: formatLocationHint(plz, preferences.city, preferences.nearbyAreas, region),
        });
        setPlzMsg({
          ok: true,
          text: `${region} lokal erkannt (Ortsabfrage derzeit nicht erreichbar).`,
        });
      } else {
        setPlzMsg({
          ok: false,
          text: err instanceof Error ? err.message : 'PLZ-Abfrage fehlgeschlagen.',
        });
      }
    } finally {
      setPlzBusy(false);
    }
  }

  function toggleStore(storeName: string) {
    const next = toggleStringInList(preferences.selectedStores, storeName, 1);
    if (next !== preferences.selectedStores) {
      onUpdatePreferences({ selectedStores: next });
    }
  }

  function handleAddCustomStore(e: React.FormEvent) {
    e.preventDefault();
    const clean = customStoreDraft.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (!preferences.selectedStores.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      onUpdatePreferences({ selectedStores: [...preferences.selectedStores, clean] });
    }
    setCustomStoreDraft('');
  }

  function handleAddCustomFood(e: React.FormEvent) {
    e.preventDefault();
    const clean = customFoodDraft.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (!preferredFoods.some((f) => f.toLowerCase() === clean.toLowerCase())) {
      onUpdatePreferences({ preferredFoods: [...preferredFoods, clean] });
    }
    setCustomFoodDraft('');
  }

  function handleAddCustomTag(e: React.FormEvent) {
    e.preventDefault();
    const clean = customTagDraft.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (!customTags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      onUpdatePreferences({ customTags: [...customTags, clean] });
    }
    setCustomTagDraft('');
  }

  function handleAddCustomEquipment(e: React.FormEvent) {
    e.preventDefault();
    const clean = customEquipDraft.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (!equipment[clean]) {
      onToggleEquipment(clean);
    }
    setCustomEquipDraft('');
  }

  function handleToggleDisplayField<S extends DisplaySectionKey>(
    section: S,
    key: keyof DisplayPreferences[S]
  ) {
    onUpdatePreferences({
      display: {
        ...display,
        [section]: {
          ...display[section],
          [key]: !display[section][key],
        },
      },
    });
  }

  function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    const clean = term.trim();
    if (!clean) return;
    onAddExcluded({
      itemName: clean,
      mode,
      snoozeUntil: mode === 'snooze' ? param.trim() || addDaysIso(14) : undefined,
      maxPerWeek: mode === 'max_per_week' ? Math.max(1, Number.parseInt(param, 10) || 1) : undefined,
    });
    setTerm('');
    setParam('');
  }

  const storeQuery = storeSearch.trim().toLowerCase();
  const equipQuery = equipSearch.trim().toLowerCase();
  const privacy: PrivacyPreferences = {
    ...DEFAULT_PRIVACY_PREFERENCES,
    ...(preferences.privacy ?? {}),
  };

  function updatePrivacy(patch: Partial<PrivacyPreferences>) {
    onUpdatePreferences({ privacy: { ...privacy, ...patch } });
    if (patch.lowDeviceStorage) {
      clearLazyPhotoCache(true);
    }
    window.setTimeout(() => setStorageSummary(measureDeviceStorageKb()), 50);
  }

  function handleClearLocalDeviceCaches() {
    clearLazyPhotoCache(true);
    const { removedKeys, freedKb } = clearDeviceCaches();
    setStorageSummary(measureDeviceStorageKb());
    setDataMsg({
      ok: true,
      text:
        removedKeys > 0
          ? `Geräte-Cache geleert (${removedKeys} Speicher-Einträge, ${freedKb} KB freigegeben) — Serverdaten bleiben vollständig erhalten.`
          : 'Geräte-Cache ist bereits minimal.',
    });
  }

  function handleAddStaple(e: React.FormEvent) {
    e.preventDefault();
    const clean = stapleName.trim();
    if (!clean || !onUpdateStapleRules) return;
    const nextRule: StapleRule = {
      id: `staple-${Date.now()}`,
      name: clean,
      minQuantity: Math.max(1, Math.round(stapleMinQty || 1)),
      defaultAmount: stapleAmount.trim() || '1 Stk.',
      category: stapleCat,
      preferredStore: stapleStore.trim() || undefined,
      enabled: true,
      group: stapleGroup,
      liked: stapleLiked,
      preferredVariant: stapleVariant.trim() || undefined,
      buyStrategy: stapleBuyStrategy,
    };
    onUpdateStapleRules([nextRule, ...stapleRules]);
    setStapleName('');
    setStapleVariant('');
    setStapleAmount('1 Stk.');
    setStapleStore('');
    setStapleLiked(false);
  }

  async function handleExportVerifiedBackup() {
    if (!fullState) return;
    const { json, meta } = await createVerifiedBackupEnvelope(fullState);
    setLastBackupMeta(meta);
    downloadTextFile(
      `sparkueche-backup-${meta.exportedAt.slice(0, 10)}.json`,
      json,
      'application/json;charset=utf-8'
    );
    setDataMsg({
      ok: true,
      text: `Voll-Backup mit SHA-256 Prüfsumme erstellt (${meta.sha256.slice(0, 12)}…).`,
    });
  }

  async function handleVerifyBackupFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const verified = await verifyBackupPayload(text);
      setDataMsg({ ok: verified.ok, text: verified.summary });
    } catch {
      setDataMsg({ ok: false, text: 'Backup-Datei konnte nicht verifiziert werden (ungültiges JSON).' });
    }
  }

  async function handleJsonImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportStateJson) return;
    try {
      const text = await file.text();
      const verified = await verifyBackupPayload(text);
      if (verified.hasEnvelope && verified.validChecksum === false) {
        setDataMsg({ ok: false, text: verified.summary });
        return;
      }
      const parsed = verified.state;
      if (!parsed || !Array.isArray(parsed.inventory) || !parsed.preferences) {
        setDataMsg({ ok: false, text: 'Ungültige SparKüche-Sicherungsdatei (inventory oder preferences fehlt).' });
        return;
      }
      const { recipeModel: _rm, visionModel: _vm, llmPowerProfile: _lp, ...safePrefs } = parsed.preferences;
      onImportStateJson({ ...parsed, preferences: safePrefs });
      setDataMsg({
        ok: true,
        text: `Sicherung wiederhergestellt (${parsed.inventory.length} Artikel) · SHA-256 ${verified.sha256.slice(0, 12)}…`,
      });
    } catch {
      setDataMsg({ ok: false, text: 'JSON-Datei konnte nicht gelesen werden.' });
    }
  }

  const subTabs: Array<SubTabItem<SettingsSubTab>> = [
    { key: 'display', label: 'Oberfläche & Ansicht', icon: <Eye className="w-3.5 h-3.5" /> },
    { key: 'cooking', label: 'Küche & Vorlieben', icon: <Utensils className="w-3.5 h-3.5" /> },
    { key: 'storage', label: 'Vorrat, Dosen & Regeln', badge: stapleRules.length || undefined, icon: <Box className="w-3.5 h-3.5" /> },
    { key: 'stores', label: 'Standort & Märkte', badge: preferences.selectedStores.length, icon: <MapPin className="w-3.5 h-3.5" /> },
    { key: 'privacy', label: 'Datenschutz & Daten', icon: <Lock className="w-3.5 h-3.5" /> },
    { key: 'system', label: 'System & Konto', icon: <Server className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
          Einstellungen &amp; Kontrolle
        </h1>
        <p className="mt-1 text-sm text-[#CFC1CB]">
          Klar unterteilt nach Oberfläche, Küche, Vorrats-Regeln, Märkten, Datenschutz &amp; System.
        </p>
      </div>

      <SubTabBar
        ariaLabel="Einstellungsbereiche"
        items={subTabs}
        active={activeSubTab}
        onChange={setActiveSubTab}
      />

      {/* SUB-TAB 1: Oberfläche & Ansicht */}
      {activeSubTab === 'display' && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                <Palette className="w-4 h-4 text-[#DE6B9C]" />
                Farbthema &amp; Erscheinungsbild
              </h2>
              <p className="text-xs text-[#A896A3] mt-0.5">
                Farbdesign für PC &amp; Handy wählen oder Ersteinrichtung starten.
              </p>
            </div>
            {onOpenIntroSetup && (
              <button
                type="button"
                onClick={onOpenIntroSetup}
                className="h-9 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Ersteinrichtung starten
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {THEME_OPTIONS.map((t) => {
              const activeTheme = (preferences.theme ?? 'bordeaux') === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={activeTheme}
                  onClick={() => onUpdatePreferences({ theme: t.id })}
                  className={`rounded-lg border p-2.5 text-left transition-colors flex items-center gap-2.5 cursor-pointer ${
                    activeTheme
                      ? 'border-[#C94B82] bg-[#6D214F]/25'
                      : 'border-[#F5EFF3]/10 bg-[#18121B] hover:border-[#C94B82]/45'
                  }`}
                >
                  <span
                    className="w-8 h-8 rounded-md border border-black/25 shrink-0 flex items-center justify-center"
                    style={{ backgroundColor: t.baseHex }}
                  >
                    <span
                      className="w-4 h-4 rounded-full border border-white/25"
                      style={{ backgroundColor: t.accentHex }}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#F5EFF3] truncate">{t.label}</p>
                    <p className="text-[11px] text-[#A896A3] truncate">{t.subtitle}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F5EFF3]/[0.08] pt-4">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#DE6B9C]" />
              Anzeige &amp; Informationsdichte
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Detailtiefe in Listen wählen — einzelne Felder sind auch direkt im Tab über „Anzeige“ umschaltbar.
            </p>
          </div>
          <div className="inline-flex rounded-lg bg-[#120F14] p-1 border border-[#F5EFF3]/10">
            {DENSITY_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                title={opt.hint}
                onClick={() => onUpdatePreferences({ display: structuredClone(DISPLAY_PRESETS[opt.key]) })}
                aria-pressed={display.density === opt.key}
                className={`h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  display.density === opt.key
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 border-t border-[#F5EFF3]/[0.08] pt-4">
          <div className="space-y-2">
            <div>
              <p className="text-xs font-semibold text-[#F5EFF3]">Produktbilder-Modus</p>
              <p className="text-[11px] text-[#A896A3] mt-0.5">
                Steuert Produktfotos und lokale Studio-Aufnahmen.
              </p>
            </div>
            <div className="inline-flex flex-wrap rounded-lg bg-[#120F14] p-1 border border-[#F5EFF3]/10 gap-0.5">
              {(
                [
                  { key: 'all', label: 'Echte + passende Studiofotos' },
                  { key: 'real_only', label: 'Nur echte Produktfotos' },
                  { key: 'icons_only', label: 'Nur Symbole' },
                ] as const
              ).map((opt) => {
                const active = (preferences.photoMode ?? 'all') === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ photoMode: opt.key })}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                      active ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col justify-between gap-2">
            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-[#F5EFF3]">Mitlernende Vorlieben</p>
                <p className="text-[11px] text-[#A896A3] mt-0.5">
                  Merkt sich lokal, was du oft kochst, pausierst oder tauschst.
                </p>
              </div>
              <input
                type="checkbox"
                checked={preferences.adaptivePromptsEnabled !== false}
                onChange={(e) => onUpdatePreferences({ adaptivePromptsEnabled: e.target.checked })}
                className="mt-0.5 accent-[#C94B82] shrink-0"
              />
            </label>
            {onResetTasteMemory && (
              <div>
                <button
                  type="button"
                  onClick={onResetTasteMemory}
                  className="text-[11px] text-[#A896A3] hover:text-[#E66A6A] underline underline-offset-2 cursor-pointer"
                >
                  Lernverlauf zurücksetzen
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-[#F5EFF3]/[0.06] pt-3.5">
            <div>
              <p className="text-xs font-semibold text-[#F5EFF3]">Handy-Startansicht</p>
              <p className="text-[11px] text-[#A896A3] mt-0.5">
                Startet die Smartphone-Ansicht automatisch auf deiner wichtigsten Seite.
              </p>
            </div>
            <div className="inline-flex flex-wrap rounded-lg bg-[#120F14] p-1 border border-[#F5EFF3]/10 gap-0.5">
              {(
                [
                  { key: 'shopping', label: 'Einkaufsliste' },
                  { key: 'inventory', label: 'Vorrat' },
                  { key: 'cook', label: 'Kochen' },
                  { key: 'camera', label: 'Kamera & Scan' },
                ] as Array<{ key: MobileStartTab; label: string }>
              ).map((opt) => {
                const active = (preferences.mobileStartTab ?? 'shopping') === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ mobileStartTab: opt.key })}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                      active ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 border-t border-[#F5EFF3]/[0.06] pt-3.5">
            <div>
              <label htmlFor="pref-default-store" className="text-xs font-semibold text-[#F5EFF3] block">
                Standard-Markt für Schnell-Einkäufe
              </label>
              <p className="text-[11px] text-[#A896A3] mt-0.5">
                Vorausgewählt beim Übernehmen von Zutaten auf die Einkaufsliste.
              </p>
            </div>
            <select
              id="pref-default-store"
              value={preferences.defaultShoppingStore ?? ''}
              onChange={(e) => onUpdatePreferences({ defaultShoppingStore: e.target.value })}
              className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
            >
              <option value="">
                Automatisch ({preferences.selectedStores[0] ?? 'Beliebig'})
              </option>
              {preferences.selectedStores.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
              <option value="Beliebig">Beliebig</option>
            </select>
          </div>
        </div>

        <details className="border-t border-[#F5EFF3]/[0.08] pt-3.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Einzelne Felder pro Bereich anpassen
          </summary>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(Object.keys(DISPLAY_SECTION_TITLES) as DisplaySectionKey[]).map((sectionKey) => {
              const sectionRecord = display[sectionKey] as Record<string, boolean>;
              const fields = DISPLAY_FIELD_LABELS[sectionKey] as Array<{ key: string; label: string }>;
              return (
                <div key={sectionKey} className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#DE6B9C]">
                    {DISPLAY_SECTION_TITLES[sectionKey]}
                  </p>
                  {fields.map((field) => (
                    <label
                      key={field.key}
                      className="flex items-center gap-2 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(sectionRecord[field.key])}
                        onChange={() =>
                          handleToggleDisplayField(
                            sectionKey,
                            field.key as keyof DisplayPreferences[typeof sectionKey]
                          )
                        }
                        className="accent-[#C94B82]"
                      />
                      <span>{field.label}</span>
                    </label>
                  ))}
                </div>
              );
            })}
          </div>
        </details>
        </section>
      )}

      {/* SUB-TAB 6: System & Konto (Teil 1) */}
      {activeSubTab === 'system' && !serverMode && (
        <>
          {onInviteAuthChange && (
            <EmailInvitePanel
              authToken={inviteAuthToken}
              currentUser={inviteUser}
              initialEmail={inviteInitialEmail}
              onAuthChange={onInviteAuthChange}
              onOpenIntroSetup={onOpenIntroSetup}
              onOpenAdminTab={onOpenAdminTab}
            />
          )}
          <section className="rounded-xl bg-[#1D1620] border border-[#C94B82]/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[#F5EFF3]">
                Self-Hosted Server v3.0 — FastAPI + SQLite + Ollama (sparkueche.local)
              </h2>
              <p className="text-xs text-[#CFC1CB] max-w-2xl">
                Enthält den FastAPI-Server (<code className="text-[#F5EFF3]">server_app.py</code>) mit Invite-Only-Zugang,
                TOTP-2FA, Reset-Links, DSGVO-Export/-Löschung, Fair-Queuing-LLM-Warteschlange, Tages-Kontingenten und
                automatischer Update-Migration per <code className="text-[#F5EFF3]">./scripts/migrate_to_local_server.sh --pull</code>.
              </p>
            </div>
            <div className="flex flex-col items-stretch sm:items-end gap-1.5 shrink-0">
              <button
                type="button"
                disabled={downloading}
                onClick={handleDownloadBundle}
                className="h-10 px-4 inline-flex items-center justify-center gap-2 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {downloading ? 'Lade Paket …' : 'Server-Paket v3.0 laden (.tar.gz)'}
              </button>
              {downloadError && <span className="text-[11px] text-[#E66A6A]">{downloadError}</span>}
            </div>
          </section>
        </>
      )}

      {/* Server Mode: Account & Change Password */}
      {activeSubTab === 'system' && serverMode && currentUser && (
        <section className="rounded-xl bg-[#1D1620] border border-[#C94B82]/30 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#DE6B9C]" />
              Konto &amp; Sicherheit
            </h2>
            <span className="text-xs text-[#CFC1CB]">
              Angemeldet als <span className="text-[#F5EFF3] font-medium">{currentUser.displayName}</span> (@{currentUser.username} · {currentUser.role === 'admin' ? 'Admin' : 'Mitglied'})
            </span>
          </div>
          <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <input type="text" name="username" value={currentUser.username} readOnly autoComplete="username" className="sr-only" tabIndex={-1} aria-hidden="true" />
            <div className="sm:col-span-4">
              <label htmlFor="pw-current" className="block text-xs text-[#CFC1CB] mb-1">
                Aktuelles Passwort
              </label>
              <input
                id="pw-current"
                name="current_password"
                type="password"
                required
                autoComplete="current-password"
                value={curPw}
                onChange={(e) => setCurPw(e.target.value)}
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-5">
              <label htmlFor="pw-new" className="block text-xs text-[#CFC1CB] mb-1">
                Neues Passwort (mind. 10 Zeichen)
              </label>
              <input
                id="pw-new"
                name="new_password"
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
              />
            </div>
            <button
              type="submit"
              disabled={pwBusy}
              className="sm:col-span-3 h-10 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3]"
            >
              {pwBusy ? 'Speichere …' : 'Passwort ändern'}
            </button>
          </form>
          {pwMsg && (
            <p role="status" className={`text-xs ${pwMsg.ok ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
              {pwMsg.text}
            </p>
          )}

          {/* Two-Factor Authentication (TOTP) */}
          <div className="pt-4 border-t border-[#F5EFF3]/[0.08] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#DE6B9C]" />
                  Zwei-Faktor-Schutz (Authenticator-App / TOTP)
                </h3>
                <p className="text-[11px] text-[#A896A3] mt-0.5">
                  {totpStatus?.enabled
                    ? `Aktiviert${totpStatus.recoveryCodesRemaining ? ` · noch ${totpStatus.recoveryCodesRemaining} Wiederherstellungscode(s)` : ''}`
                    : 'Schützt dein Konto bei Anmeldung aus dem Internet zusätzlich per 6-stelligem Code.'}
                </p>
              </div>
              {!totpStatus?.enabled && !totpSetup && (
                <button
                  type="button"
                  disabled={totpBusy}
                  onClick={() => void handleStartTotpSetup()}
                  className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] cursor-pointer"
                >
                  2FA einrichten
                </button>
              )}
            </div>

            {totpMsg && (
              <p role="status" className={`text-xs ${totpMsg.ok ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
                {totpMsg.text}
              </p>
            )}

            {totpSetup && !totpStatus?.enabled && (
              <div className="rounded-lg bg-[#161119] border border-[#C94B82]/35 p-4 flex flex-col sm:flex-row gap-4 items-start">
                <QrCodeBox value={totpSetup.otpauthUri} size={140} label="In Authenticator scannen" />
                <form onSubmit={handleEnableTotp} className="flex-1 space-y-3 min-w-0">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-[#F5EFF3]">
                      Manueller Schlüssel (falls kein Scanner verfügbar):
                    </p>
                    <code className="block rounded bg-[#120F14] border border-[#F5EFF3]/10 px-2.5 py-1.5 text-[11px] font-mono text-[#CFC1CB] break-all">
                      {totpSetup.secret}
                    </code>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex-1 min-w-[160px]">
                      <label htmlFor="totp-verify-code" className="block text-xs text-[#CFC1CB] mb-1">
                        6-stelliger Bestätigungscode
                      </label>
                      <input
                        id="totp-verify-code"
                        type="text"
                        required
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        value={totpVerifyCode}
                        onChange={(e) => setTotpVerifyCode(e.target.value)}
                        placeholder="123456"
                        className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs font-mono text-[#F5EFF3]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={totpBusy}
                      className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] cursor-pointer"
                    >
                      Aktivieren
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTotpSetup(null);
                        setTotpVerifyCode('');
                      }}
                      className="h-9 px-3 rounded-lg border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      Abbrechen
                    </button>
                  </div>
                </form>
              </div>
            )}

            {totpRecoveryCodes && totpRecoveryCodes.length > 0 && (
              <div className="rounded-lg bg-[#161119] border border-[#6EC494]/40 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#8CE0B0]">
                    Einmalige Wiederherstellungscodes (nur jetzt sichtbar)
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(totpRecoveryCodes.join('\n')).catch(() => {});
                        setRecoveryCopied(true);
                        window.setTimeout(() => setRecoveryCopied(false), 2200);
                      }
                    }}
                    className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#6EC494]/45 text-[11px] font-medium text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {recoveryCopied ? <Check className="w-3 h-3 text-[#6EC494]" /> : <Copy className="w-3 h-3" />}
                    {recoveryCopied ? 'Kopiert' : 'Alle kopieren'}
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 font-mono text-xs text-[#F5EFF3]">
                  {totpRecoveryCodes.map((c) => (
                    <span key={c} className="rounded bg-[#120F14] border border-[#F5EFF3]/10 px-2 py-1 text-center">
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {totpStatus?.enabled && (
              <form onSubmit={handleDisableTotp} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-5">
                  <label htmlFor="totp-disable-pw" className="block text-xs text-[#CFC1CB] mb-1">
                    Passwort (zum Deaktivieren von 2FA)
                  </label>
                  <input
                    id="totp-disable-pw"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={totpDisablePw}
                    onChange={(e) => setTotpDisablePw(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="totp-disable-code" className="block text-xs text-[#CFC1CB] mb-1">
                    Aktueller Code oder Recovery-Code
                  </label>
                  <input
                    id="totp-disable-code"
                    type="text"
                    required
                    autoComplete="one-time-code"
                    value={totpDisableCode}
                    onChange={(e) => setTotpDisableCode(e.target.value)}
                    placeholder="123456"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs font-mono text-[#F5EFF3]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={totpBusy}
                  className="sm:col-span-3 h-9 rounded-lg border border-[#E66A6A]/45 hover:bg-[#E66A6A]/15 text-xs font-medium text-[#F5B5B5] cursor-pointer"
                >
                  2FA deaktivieren
                </button>
              </form>
            )}
          </div>

          {accountSummary && (
            <div className="pt-4 border-t border-[#F5EFF3]/[0.08] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#F5EFF3]">
                  {Object.values(accountSummary.quotas).some((q) => q.limit > 0)
                    ? 'Dein Konto-Speicher & heutige KI-Kontingente'
                    : 'Dein Konto-Speicher & heutige Nutzung (kein Tageslimit)'}
                </span>
                <span className="text-[#CFC1CB] tabular-nums">
                  Medien-Speicher: {accountSummary.storage.usedMb.toFixed(1)} / {accountSummary.storage.limitMb} MB
                </span>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] text-[#CFC1CB] tabular-nums">
                {Object.entries(accountSummary.quotas).map(([k, q]) => {
                  const labels: Record<string, string> = {
                    scan: 'Scans',
                    recipe: 'Rezepte',
                    plan: 'Wochenpläne',
                    followup: 'Rückfragen',
                    appliance: 'Geräte-Erkennung',
                  };
                  return (
                    <span
                      key={k}
                      className="rounded-md bg-[#161119] border border-[#F5EFF3]/[0.08] px-2.5 py-1"
                    >
                      {labels[k] || k}:{' '}
                      {q.limit > 0 ? `${q.used} / ${q.limit}` : `${q.used} heute · unbegrenzt`}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Server Mode: Admin User Management */}
      {activeSubTab === 'system' && isAdmin && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#DE6B9C]" />
              Haushaltskonten verwalten ({users.length})
            </h2>
            {users.length > 1 && (
              <SortControl
                id="users-sort"
                label="Konten sortieren"
                options={USER_SORT_OPTIONS}
                value={userSort}
                direction={userSortDir}
                onChangeValue={setUserSort}
                onToggleDirection={() => setUserSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              />
            )}
          </div>

          <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-3">
              <label htmlFor="new-u-name" className="block text-xs text-[#CFC1CB] mb-1">
                Benutzername
              </label>
              <input
                id="new-u-name"
                type="text"
                required
                autoComplete="off"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="z. B. anna"
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="new-u-display" className="block text-xs text-[#CFC1CB] mb-1">
                Name
              </label>
              <input
                id="new-u-display"
                type="text"
                autoComplete="off"
                value={newDisplay}
                onChange={(e) => setNewDisplay(e.target.value)}
                placeholder="Anna"
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="new-u-pw" className="block text-xs text-[#CFC1CB] mb-1">
                Startpasswort (≥ 10)
              </label>
              <input
                id="new-u-pw"
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={newUserPw}
                onChange={(e) => setNewUserPw(e.target.value)}
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="new-u-role" className="block text-xs text-[#CFC1CB] mb-1">
                Rolle
              </label>
              <select
                id="new-u-role"
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value === 'admin' ? 'admin' : 'member')}
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value="member">Mitglied</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <button
              type="submit"
              className="sm:col-span-2 h-9 inline-flex items-center justify-center gap-1 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Anlegen
            </button>
          </form>

          {adminMsg && (
            <p role="status" className={`text-xs ${adminMsg.ok ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
              {adminMsg.text}
            </p>
          )}

          {createdResetLink && (
            <div className="rounded-lg bg-[#161119] border border-[#6EC494]/40 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#8CE0B0]">
                  Einmal-Reset-Link für @{createdResetLink.username} (gültig bis{' '}
                  {createdResetLink.expiresAt.slice(0, 16).replace('T', ' ')} UTC)
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    if (navigator.clipboard?.writeText) {
                      await navigator.clipboard.writeText(createdResetLink.url).catch(() => {});
                      setResetLinkCopied(true);
                      window.setTimeout(() => setResetLinkCopied(false), 2200);
                    }
                  }}
                  className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#6EC494]/45 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {resetLinkCopied ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                  {resetLinkCopied ? 'Kopiert' : 'Link kopieren'}
                </button>
              </div>
              <input
                type="text"
                readOnly
                value={createdResetLink.url}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full h-9 rounded bg-[#120F14] border border-[#F5EFF3]/12 px-2.5 text-[11px] font-mono text-[#CFC1CB]"
              />
            </div>
          )}

          <ul className="divide-y divide-[#F5EFF3]/[0.07] text-xs">
            {sortedUsers.map((u) => (
              <li key={u.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[#F5EFF3] font-medium">{u.displayName}</span>{' '}
                  <span className="text-[#A896A3]">
                    @{u.username} · {u.role === 'admin' ? 'Admin' : 'Mitglied'} · {u.isActive ? 'aktiv' : 'deaktiviert'} ·{' '}
                    <span className={u.totpEnabled ? 'text-[#6EC494]' : 'text-[#A896A3]'}>
                      {u.totpEnabled ? '2FA aktiv' : '2FA aus'}
                    </span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    autoComplete="new-password"
                    aria-label={`Neues Passwort für ${u.username}`}
                    placeholder="Neues Passwort (≥ 10)"
                    value={resetDrafts[u.id] || ''}
                    onChange={(e) => setResetDrafts((prev) => ({ ...prev, [u.id]: e.target.value }))}
                    className="h-8 w-40 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleResetUserPw(u)}
                    className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#F5EFF3]"
                  >
                    Passwort setzen
                  </button>
                  {u.isActive && (
                    <button
                      type="button"
                      onClick={() => void handleCreateResetLink(u)}
                      className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/50 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      Reset-Link
                    </button>
                  )}
                  {u.id !== currentUser?.id && (
                    <button
                      type="button"
                      onClick={() => void handleToggleUser(u)}
                      className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-[#CFC1CB] hover:text-[#F5EFF3]"
                    >
                      {u.isActive ? 'Deaktivieren' : 'Aktivieren'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Server Mode: Admin Invite-Only Access Management */}
      {activeSubTab === 'system' && isAdmin && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                <Ticket className="w-4 h-4 text-[#DE6B9C]" />
                Einladungen (Registrierung nur auf Einladung)
              </h2>
              <p className="text-xs text-[#A896A3] mt-0.5">
                Erstelle persönliche Einladungslinks mit Ablaufdatum — ohne gültige Einladung ist keine Registrierung möglich.
              </p>
            </div>
            <span className="text-xs text-[#CFC1CB] tabular-nums">
              {invitations.filter((i) => i.status === 'active').length} aktiv
            </span>
          </div>

          <form onSubmit={handleCreateInvitation} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-4">
              <label htmlFor="inv-label" className="block text-xs text-[#CFC1CB] mb-1">
                Hinweis / Eingeladene Person
              </label>
              <input
                id="inv-label"
                type="text"
                maxLength={80}
                value={inviteLabel}
                onChange={(e) => setInviteLabel(e.target.value)}
                placeholder="z. B. Lisa, Mitbewohner"
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="inv-role" className="block text-xs text-[#CFC1CB] mb-1">
                Rolle
              </label>
              <select
                id="inv-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value === 'admin' ? 'admin' : 'member')}
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value="member">Mitglied</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="inv-ttl" className="block text-xs text-[#CFC1CB] mb-1">
                Gültigkeit
              </label>
              <select
                id="inv-ttl"
                value={String(inviteExpiresHours)}
                onChange={(e) => setInviteExpiresHours(Number(e.target.value) || 72)}
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value="24">24 Stunden</option>
                <option value="72">3 Tage</option>
                <option value="168">7 Tage</option>
                <option value="720">30 Tage</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="inv-uses" className="block text-xs text-[#CFC1CB] mb-1">
                Nutzungen
              </label>
              <select
                id="inv-uses"
                value={String(inviteMaxUses)}
                onChange={(e) => setInviteMaxUses(Number(e.target.value) || 1)}
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value="1">1× (Einmalig)</option>
                <option value="3">3×</option>
                <option value="5">5×</option>
              </select>
            </div>
            <button
              type="submit"
              className="sm:col-span-2 h-9 inline-flex items-center justify-center gap-1 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] cursor-pointer"
            >
              <Ticket className="w-3.5 h-3.5" />
              Einladung
            </button>
          </form>

          {inviteMsg && (
            <p role="status" className={`text-xs ${inviteMsg.ok ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
              {inviteMsg.text}
            </p>
          )}

          {createdInvite && (
            <div className="rounded-lg bg-[#161119] border border-[#6EC494]/40 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#8CE0B0]">
                  Einladungslink{createdInvite.label ? ` für „${createdInvite.label}“` : ''}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    if (navigator.clipboard?.writeText) {
                      await navigator.clipboard.writeText(createdInvite.url).catch(() => {});
                      setInviteCopied(true);
                      window.setTimeout(() => setInviteCopied(false), 2200);
                    }
                  }}
                  className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#6EC494]/45 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {inviteCopied ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                  {inviteCopied ? 'Kopiert' : 'Link kopieren'}
                </button>
              </div>
              <input
                type="text"
                readOnly
                value={createdInvite.url}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full h-9 rounded bg-[#120F14] border border-[#F5EFF3]/12 px-2.5 text-[11px] font-mono text-[#CFC1CB]"
              />
            </div>
          )}

          {invitations.length > 0 && (
            <ul className="divide-y divide-[#F5EFF3]/[0.07] text-xs">
              {invitations.map((inv) => {
                const statusLabel =
                  inv.status === 'active'
                    ? 'Offen'
                    : inv.status === 'used'
                      ? 'Eingelöst'
                      : inv.status === 'expired'
                        ? 'Abgelaufen'
                        : 'Widerrufen';
                const statusColor =
                  inv.status === 'active'
                    ? 'text-[#6EC494]'
                    : inv.status === 'used'
                      ? 'text-[#CFC1CB]'
                      : 'text-[#E66A6A]';
                return (
                  <li key={inv.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[#F5EFF3]">{inv.codeHint}</span>
                        {inv.invitedLabel && (
                          <span className="text-[#F5EFF3] font-medium">· {inv.invitedLabel}</span>
                        )}
                        <span className={`font-medium ${statusColor}`}>· {statusLabel}</span>
                      </div>
                      <p className="text-[11px] text-[#A896A3] tabular-nums">
                        Rolle: {inv.role === 'admin' ? 'Admin' : 'Mitglied'} · {inv.usesCount}/{inv.maxUses} genutzt · gültig bis{' '}
                        {inv.expiresAt.slice(0, 16).replace('T', ' ')} UTC
                        {inv.usedBy ? ` · zuletzt von @${inv.usedBy}` : ''}
                      </p>
                    </div>
                    {inv.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvitation(inv)}
                        className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                      >
                        Widerrufen
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Server Mode (Admin only): Local Ollama, Quotas, Backup & Security Audit */}
      {activeSubTab === 'system' && isAdmin && sysStatus && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Server className="w-4 h-4 text-[#DE6B9C]" />
              Lokaler Heimserver (Admin-Diagnose)
            </h2>
            <button
              type="button"
              disabled={sysRefreshing}
              onClick={() => void refreshSystemStatus()}
              className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${sysRefreshing ? 'animate-spin' : ''}`} />
              {sysRefreshing ? 'Aktualisiere …' : 'Aktualisieren'}
            </button>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-xs text-[#CFC1CB] tabular-nums">
            <span>
              Ollama:{' '}
              <span className={sysStatus.ollamaReachable ? 'text-[#6EC494]' : 'text-[#E66A6A]'}>
                {sysStatus.ollamaReachable ? 'erreichbar' : 'nicht erreichbar'}
              </span>
            </span>
            {sysStatus.ramAvailableMb !== null && (
              <span>
                Freier RAM: {(sysStatus.ramAvailableMb / 1024).toFixed(1)} GB
                {sysStatus.ramTotalMb ? ` / ${(sysStatus.ramTotalMb / 1024).toFixed(0)} GB` : ''}
              </span>
            )}
            <span>Freier Speicher: {sysStatus.diskFreeGb.toFixed(1)} GB</span>
            <span>
              Geladene Modelle: {sysStatus.runningModels.length > 0 ? sysStatus.runningModels.join(', ') : 'im Ruhezustand'}
            </span>
            {sysStatus.dualLlm && (
              <span>
                RAM-Offload:{' '}
                <span className={sysStatus.dualLlm.canOffloadNow ? 'text-[#6EC494]' : 'text-[#A896A3]'}>
                  {sysStatus.dualLlm.enabled
                    ? sysStatus.dualLlm.canOffloadNow
                      ? `bereit (≥ ${(sysStatus.dualLlm.ramMinFreeMb / 1024).toFixed(0)} GB frei)`
                      : 'pausiert (RAM-Reserve aktiv)'
                    : 'aus'}
                </span>
              </span>
            )}
            <span>
              Queue-Steuerung:{' '}
              <span className="text-[#6EC494]">
                {sysStatus.fairQueuing !== false ? 'Fair-Queuing aktiv' : 'FIFO'}
              </span>
            </span>
            {sysStatus.storage && (
              <span>
                Medien-Budget: {sysStatus.storage.usedMb.toFixed(1)} / {sysStatus.storage.limitMb} MB
              </span>
            )}
            {sysStatus.backup && (
              <span>
                Backup-Archiv:{' '}
                {sysStatus.backup.latestFile
                  ? `${sysStatus.backup.latestFile} (${
                      sysStatus.backup.latestSizeBytes > 0
                        ? `${Math.max(1, Math.round(sysStatus.backup.latestSizeBytes / 1024))} KB, `
                        : ''
                    }${sysStatus.backup.archiveCount} gesamt${
                      sysStatus.backup.latestMtime
                        ? `, ${sysStatus.backup.latestMtime.slice(0, 16).replace('T', ' ')} UTC`
                        : ''
                    })`
                  : 'noch kein Server-Archiv'}
              </span>
            )}
          </div>

          {sysStatus.quotas && Object.keys(sysStatus.quotas).length > 0 && (
            <div className="pt-2 border-t border-[#F5EFF3]/[0.07] space-y-1.5">
              <p className="text-[11px] font-medium text-[#CFC1CB]">
                {Object.values(sysStatus.quotas).some((q) => q.limit > 0)
                  ? 'Heutige KI-Kontingente (Admin-Konto):'
                  : 'Heutige Nutzung (Admin-Konto, ohne Tageslimit):'}
              </p>
              <div className="flex flex-wrap gap-2 text-[11px] text-[#A896A3] tabular-nums">
                {Object.entries(sysStatus.quotas).map(([k, q]) => (
                  <span
                    key={k}
                    className="rounded-md bg-[#161119] border border-[#F5EFF3]/[0.08] px-2.5 py-1 text-[#CFC1CB]"
                  >
                    {k}: {q.limit > 0 ? `${q.used} / ${q.limit}` : `${q.used} heute · unbegrenzt`}
                  </span>
                ))}
              </div>
            </div>
          )}

          {(() => {
            const visibleAudit = extendedAuditLogs ?? sysStatus.auditRecent ?? [];
            if (visibleAudit.length === 0) return null;
            return (
              <details className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
                <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
                  Sicherheits-Audit-Log (letzte {visibleAudit.length} Ereignisse)
                </summary>
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    disabled={auditBusy}
                    onClick={() => void handleLoadExtendedAuditLogs()}
                    className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] disabled:opacity-60 cursor-pointer"
                  >
                    {auditBusy
                      ? 'Lade Verlauf …'
                      : extendedAuditLogs !== null
                        ? 'Bis 100 Ereignisse aktualisieren'
                        : 'Mehr laden (bis 100)'}
                  </button>
                </div>
                <ul className="mt-2 divide-y divide-[#F5EFF3]/[0.06] text-[11px] tabular-nums">
                  {visibleAudit.map((entry) => (
                    <li key={entry.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#F5EFF3] font-mono">
                        {entry.eventType}
                        {entry.actorLabel ? ` · @${entry.actorLabel}` : ''}
                        {entry.detail ? ` (${entry.detail})` : ''}
                      </span>
                      <span className="text-[#A896A3]">
                        {entry.clientIp ? `${entry.clientIp} · ` : ''}
                        {entry.createdAt.slice(0, 19).replace('T', ' ')} UTC
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })()}

          {(sysStatus.scanDiagnostics?.length ?? 0) > 0 && (
            <details className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
              <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
                Scan-Diagnose (letzte {sysStatus.scanDiagnostics?.length} Server-Scans)
              </summary>
              <ul className="mt-2 divide-y divide-[#F5EFF3]/[0.06] text-[11px] tabular-nums">
                {sysStatus.scanDiagnostics?.map((diag, idx) => (
                  <li key={`${diag.ts}-${idx}`} className="py-1.5 space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#F5EFF3] font-mono">
                        <span className={diag.status === 'ok' ? 'text-[#6EC494]' : 'text-[#E66A6A]'}>
                          {diag.status.toUpperCase()}
                        </span>{' '}
                        · {diag.scanType}/{diag.stage} · {diag.engine || diag.model || 'lokal'}
                        {diag.store ? ` · ${diag.store}` : ''}
                      </span>
                      <span className="text-[#A896A3]">
                        OCR {diag.ocrItems}→{diag.finalItems} Art. ({diag.ocrChars} Z.) ·{' '}
                        {(diag.durationMs / 1000).toFixed(1)}s · {diag.ts.slice(11, 19)} UTC
                      </span>
                    </div>
                    {diag.error && <p className="text-[#E66A6A] font-mono break-all">Fehler: {diag.error}</p>}
                    {diag.sample && <p className="text-[#A896A3] truncate">Auszug: {diag.sample}</p>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {/* Location & Active Stores */}
      {activeSubTab === 'stores' && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#DE6B9C]" />
              Standort &amp; Märkte
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Steuert regionale Prospekte, Aldi-Region und deine Schnellauswahl — inklusive Asia- &amp; Bio-Märkten.
            </p>
          </div>
          <span className="text-xs text-[#CFC1CB] tabular-nums">
            {preferences.selectedStores.length} aktiv
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-2">
            <label htmlFor="loc-plz" className="block text-xs text-[#CFC1CB] mb-1">
              PLZ
            </label>
            <input
              id="loc-plz"
              type="text"
              inputMode="numeric"
              maxLength={5}
              value={preferences.postalCode}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 5);
                const region = digits.length === 5 ? detectAldiRegion(digits) : preferences.aldiRegion;
                onUpdatePreferences({ postalCode: digits, aldiRegion: region });
              }}
              placeholder="85635"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] tabular-nums"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="button"
              disabled={plzBusy}
              onClick={() => void handleLookupPlz()}
              className="w-full h-10 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3]"
            >
              <Search className="w-3.5 h-3.5" />
              {plzBusy ? 'Prüfe …' : 'PLZ prüfen'}
            </button>
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="loc-city" className="block text-xs text-[#CFC1CB] mb-1">
              Ort
            </label>
            <input
              id="loc-city"
              type="text"
              value={preferences.city}
              onChange={(e) => onUpdatePreferences({ city: e.target.value })}
              placeholder="z. B. Höhenkirchen-Siegertsbrunn"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
            />
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="loc-state" className="block text-xs text-[#CFC1CB] mb-1">
              Bundesland (Feiertage)
            </label>
            <select
              id="loc-state"
              value={preferences.federalState ?? ''}
              onChange={(e) =>
                onUpdatePreferences({
                  federalState: e.target.value as GermanFederalState,
                })
              }
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
            >
              <option value="">Nur bundesweit</option>
              {GERMAN_FEDERAL_STATES.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.label} ({st.code})
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="loc-nearby" className="block text-xs text-[#CFC1CB] mb-1">
              Nachbarorte (opt.)
            </label>
            <input
              id="loc-nearby"
              type="text"
              value={preferences.nearbyAreas}
              onChange={(e) => onUpdatePreferences({ nearbyAreas: e.target.value })}
              placeholder="z. B. Brunnthal"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
            />
          </div>
        </div>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Suchradius, Aldi-Region &amp; REWE-Markt-ID ({preferences.radiusKm} km · {preferences.aldiRegion})
          </summary>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
            <div className="sm:col-span-5">
              <div className="flex items-center justify-between text-xs text-[#CFC1CB] mb-1.5">
                <label htmlFor="loc-radius">Suchradius</label>
                <span className="font-medium text-[#F5EFF3] tabular-nums">{preferences.radiusKm} km</span>
              </div>
              <input
                id="loc-radius"
                type="range"
                min={1}
                max={25}
                value={preferences.radiusKm}
                onChange={(e) =>
                  onUpdatePreferences({ radiusKm: Math.max(1, Math.min(25, Number(e.target.value) || 10)) })
                }
                className="w-full accent-[#C94B82]"
              />
              <p className="text-[11px] text-[#A896A3] mt-1">
                Nur für relevante Märkte — keine Fahrt- oder Distanzkostenberechnung.
              </p>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="loc-aldi" className="block text-xs text-[#CFC1CB] mb-1">
                Aldi-Region
              </label>
              <select
                id="loc-aldi"
                value={preferences.aldiRegion}
                onChange={(e) => {
                  const region: AldiRegion = e.target.value === 'Aldi Nord' ? 'Aldi Nord' : 'Aldi Süd';
                  onUpdatePreferences({
                    aldiRegion: region,
                    selectedStores: swapAldiInStores(preferences.selectedStores, region),
                  });
                }}
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              >
                <option value="Aldi Süd">Aldi Süd</option>
                <option value="Aldi Nord">Aldi Nord</option>
              </select>
            </div>
            <div className="sm:col-span-4">
              <label htmlFor="loc-rewe" className="block text-xs text-[#CFC1CB] mb-1">
                REWE-Markt-ID (nur Ziffern)
              </label>
              <input
                id="loc-rewe"
                type="text"
                inputMode="numeric"
                value={preferences.reweMarketId}
                onChange={(e) =>
                  onUpdatePreferences({ reweMarketId: e.target.value.replace(/\D/g, '').slice(0, 12) })
                }
                placeholder="840153"
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
          </div>
        </details>

        {plzMsg && (
          <p role="status" className={`text-xs ${plzMsg.ok ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
            {plzMsg.text}
          </p>
        )}

        {reweMarkets.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs text-[#CFC1CB]">Gefundene REWE-Märkte (klicken zum Übernehmen):</p>
            <div className="flex flex-wrap gap-2">
              {reweMarkets.map((m) => (
                <button
                  key={m.marketId}
                  type="button"
                  onClick={() => onUpdatePreferences({ reweMarketId: m.marketId })}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs text-left transition-colors ${
                    preferences.reweMarketId === m.marketId
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  <span className="font-medium text-[#F5EFF3]">{m.name || 'REWE'}</span>{' '}
                  <span className="text-[#A896A3] tabular-nums">
                    ({m.marketId}){m.street ? ` · ${m.street}` : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-[#F5EFF3]/[0.08]">
          <button
            type="button"
            onClick={() => setMarketsOpen((v) => !v)}
            aria-expanded={marketsOpen}
            className="w-full rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 hover:border-[#C94B82]/45 px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
          >
            <div className="min-w-0">
              <span className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-[#DE6B9C]" />
                Märkte ({preferences.selectedStores.length} aktiv)
              </span>
              <p className="text-[11px] text-[#A896A3] truncate mt-0.5">
                {preferences.selectedStores.length > 0
                  ? preferences.selectedStores.join(', ')
                  : 'Tippen, um Supermärkte auszuwählen'}
              </p>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[#A896A3] shrink-0 transition-transform ${marketsOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {marketsOpen && (
            <div className="space-y-3 pt-3">
              <p className="text-xs text-[#CFC1CB] inline-flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-[#DE6B9C]" />
                Schnellauswahl &amp; aktive Märkte
              </p>
              <div className="flex flex-wrap gap-2">
                {primaryStores.map((storeName) => {
                  const active = preferences.selectedStores.includes(storeName);
                  return (
                    <button
                      key={storeName}
                      type="button"
                      onClick={() => toggleStore(storeName)}
                      aria-pressed={active}
                      className={`h-8 px-3 rounded-lg border text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {storeName}
                    </button>
                  );
                })}
                {customStores.map((storeName) => (
                  <span
                    key={storeName}
                    className="h-8 pl-3 pr-1.5 inline-flex items-center gap-1.5 rounded-lg border bg-[#6D214F] border-[#C94B82] text-xs font-medium text-[#F5EFF3]"
                  >
                    {storeName}
                    <button
                      type="button"
                      onClick={() => toggleStore(storeName)}
                      aria-label={`Markt ${storeName} entfernen`}
                      className="p-0.5 rounded hover:bg-[#F5EFF3]/15"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>

              <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
                <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
                  Weitere Märkte anzeigen (+{extraStoreCount}: Asia, Bio, International, Großhandel …)
                </summary>
                <div className="mt-3 space-y-3">
                  <div className="relative max-w-xs">
                    <Search className="w-3.5 h-3.5 text-[#A896A3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      aria-label="Märkte durchsuchen"
                      value={storeSearch}
                      onChange={(e) => setStoreSearch(e.target.value)}
                      placeholder="Markt suchen (z. B. Go Asia, Denn's) …"
                      className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#F5EFF3]"
                    />
                  </div>
                  {STORE_GROUPS.map((group) => {
                    const items = storeQuery
                      ? group.items.filter((s) => s.toLowerCase().includes(storeQuery))
                      : group.items;
                    if (items.length === 0) return null;
                    return (
                      <div key={group.id} className="space-y-1.5">
                        <p className="text-[11px] font-semibold text-[#DE6B9C]">{group.label}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {items.map((storeName) => {
                            const active = preferences.selectedStores.includes(storeName);
                            return (
                              <button
                                key={storeName}
                                type="button"
                                onClick={() => toggleStore(storeName)}
                                aria-pressed={active}
                                className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                                  active
                                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                    : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                }`}
                              >
                                {storeName}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>

              <form onSubmit={handleAddCustomStore} className="flex flex-wrap gap-2 pt-1">
                <label htmlFor="custom-store-input" className="sr-only">
                  Eigenen lokalen Markt hinzufügen
                </label>
                <input
                  id="custom-store-input"
                  type="text"
                  value={customStoreDraft}
                  onChange={(e) => setCustomStoreDraft(e.target.value)}
                  placeholder="Eigenen Markt ergänzen (z. B. lokaler Asia-Shop, Hofladen)"
                  className="flex-1 min-w-[220px] h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
                />
                <button
                  type="submit"
                  className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Markt hinzufügen
                </button>
              </form>
            </div>
          )}

          {/* Favorite places, distance & staleness tracker settings */}
          <div className="space-y-3 pt-3 border-t border-[#F5EFF3]/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                  <Star className="w-3.5 h-3.5 text-[#E4B45C]" />
                  Lieblingsorte, Entfernung &amp; Distanz-Aktualität
                </p>
                <p className="text-[11px] text-[#A896A3]">
                  Favoriten werden im Wochenplan bevorzugt. Veraltete Distanzen (Schätzung) können später automatisch per GPS/Tracking aktualisiert werden.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-1.5 text-[#CFC1CB]">
                  <span>Angebote veraltet ab:</span>
                  <select
                    value={preferences.offersStaleAfterDays ?? 7}
                    onChange={(e) => onUpdatePreferences({ offersStaleAfterDays: Number(e.target.value) })}
                    className="h-7 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                  >
                    <option value={5}>5 Tage</option>
                    <option value={7}>7 Tage</option>
                    <option value={10}>10 Tage</option>
                    <option value={14}>14 Tage</option>
                  </select>
                </label>
                <label className="inline-flex items-center gap-1.5 text-[#CFC1CB]">
                  <span>Plan-Horizont:</span>
                  <select
                    value={preferences.defaultPlanDays ?? 7}
                    onChange={(e) => onUpdatePreferences({ defaultPlanDays: Number(e.target.value) })}
                    className="h-7 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                  >
                    <option value={3}>3 Tage</option>
                    <option value={5}>5 Tage</option>
                    <option value={7}>7 Tage</option>
                    <option value={10}>10 Tage</option>
                    <option value={14}>14 Tage</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {preferences.selectedStores.map((storeName) => {
                const place = getStorePlaceMeta(storeName, preferences.storePlaces);
                const updatePlace = (patch: Partial<typeof place>) => {
                  const currentPlaces = preferences.storePlaces ?? {};
                  onUpdatePreferences({
                    storePlaces: {
                      ...currentPlaces,
                      [storeName]: {
                        ...place,
                        ...patch,
                        store: storeName,
                      },
                    },
                  });
                };
                return (
                  <div
                    key={storeName}
                    className={`rounded-lg border p-2.5 space-y-2 text-xs ${
                      place.isFavorite
                        ? 'border-[#E4B45C]/45 bg-[#241B28]'
                        : 'border-[#F5EFF3]/10 bg-[#18121B]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#F5EFF3] truncate">{storeName}</span>
                      <button
                        type="button"
                        onClick={() => updatePlace({ isFavorite: !place.isFavorite })}
                        aria-pressed={place.isFavorite}
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                          place.isFavorite
                            ? 'bg-[#E4B45C]/15 text-[#E4B45C]'
                            : 'bg-[#120F14] text-[#A896A3] hover:text-[#F5EFF3]'
                        }`}
                      >
                        <Star className={`w-3 h-3 ${place.isFavorite ? 'fill-[#E4B45C]' : ''}`} />
                        {place.isFavorite ? 'Favorit' : 'Normal'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#CFC1CB]">
                        <span>Distanz:</span>
                        <input
                          type="number"
                          min={0.1}
                          max={50}
                          step={0.1}
                          value={place.distanceKm ?? ''}
                          placeholder="km"
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : undefined;
                            updatePlace({
                              distanceKm: val,
                              distanceIsStale: false,
                              distanceUpdatedAt: new Date().toISOString().slice(0, 10),
                            });
                          }}
                          className="w-16 h-7 rounded bg-[#120F14] border border-[#F5EFF3]/12 px-1.5 text-xs text-[#F5EFF3] tabular-nums"
                        />
                        <span>km</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          updatePlace({
                            distanceIsStale: !place.distanceIsStale,
                            distanceUpdatedAt: new Date().toISOString().slice(0, 10),
                          })
                        }
                        title={place.distanceUpdatedAt ? `Stand: ${place.distanceUpdatedAt}` : 'Distanzstatus umschalten'}
                        className={`rounded px-2 py-0.5 text-[10px] font-medium border cursor-pointer ${
                          place.distanceIsStale
                            ? 'border-[#E4B45C]/40 bg-[#E4B45C]/10 text-[#E4B45C]'
                            : 'border-[#6EC494]/40 bg-[#6EC494]/10 text-[#6EC494]'
                        }`}
                      >
                        {place.distanceIsStale ? 'Schätzung / alt' : 'Bestätigt'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        </section>
      )}

      {/* SUB-TAB 2: Küche & Vorlieben */}
      {activeSubTab === 'cooking' && (
        <div className="space-y-6">
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[#F5EFF3]">Koch- &amp; Angebotspräferenzen</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="pref-diet" className="block text-xs text-[#CFC1CB] mb-1">
              Ernährungsform
            </label>
            <select
              id="pref-diet"
              value={preferences.diet}
              onChange={(e) => onUpdatePreferences({ diet: e.target.value })}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
            >
              {DIET_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="pref-servings" className="block text-xs text-[#CFC1CB] mb-1">
              Standard-Portionen (Personen)
            </label>
            <div className="flex items-center rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 h-10 overflow-hidden">
              <button
                type="button"
                aria-label="Standard-Portionen verringern"
                onClick={() =>
                  onUpdatePreferences({ servings: Math.max(1, (preferences.servings || 1) - 1) })
                }
                className="h-full px-3 text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#F5EFF3]/[0.04] cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                id="pref-servings"
                type="number"
                min="1"
                max="12"
                value={preferences.servings}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  if (!Number.isNaN(parsed)) {
                    onUpdatePreferences({ servings: Math.max(1, Math.min(12, parsed)) });
                  }
                }}
                className="w-full h-full bg-transparent text-center text-sm text-[#F5EFF3] tabular-nums focus:outline-none"
              />
              <button
                type="button"
                aria-label="Standard-Portionen erhöhen"
                onClick={() =>
                  onUpdatePreferences({ servings: Math.min(12, (preferences.servings || 1) + 1) })
                }
                className="h-full px-3 text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#F5EFF3]/[0.04] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="mt-1 text-[11px] text-[#A896A3]">
              Standard für Wochenplan &amp; Kochen (einzelne Tage können im Plan erhöht werden).
            </p>
          </div>
          <div>
            <label htmlFor="pref-time" className="block text-xs text-[#CFC1CB] mb-1">
              Max. Kochzeit Alltag (Min.)
            </label>
            <input
              id="pref-time"
              type="number"
              min="10"
              max="180"
              step="5"
              value={preferences.maxPrepMinutes}
              onChange={(e) =>
                onUpdatePreferences({
                  maxPrepMinutes: Math.max(10, Number.parseInt(e.target.value, 10) || 30),
                })
              }
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] tabular-nums"
            />
          </div>
        </div>

        <div>
          <p className="text-xs text-[#CFC1CB] mb-2">Bevorzugte Küchen (Schnellauswahl)</p>
          <div className="flex flex-wrap gap-2">
            {visibleQuickCuisines.map((c) => {
              const active = preferences.cuisines.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => onUpdatePreferences({ cuisines: toggleStringInList(preferences.cuisines, c, 1) })}
                  aria-pressed={active}
                  className={`h-8 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </div>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Weitere Länderküchen &amp; Kochstile ({preferences.cuisines.length} Küchen · {cookingStyles.length} Stile)
          </summary>
          <div className="mt-3 space-y-3">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[#DE6B9C]">Länder- &amp; Regionalküchen</p>
              <div className="flex flex-wrap gap-1.5">
                {REGIONAL_CUISINE_OPTIONS.map((c) => {
                  const active = preferences.cuisines.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onUpdatePreferences({ cuisines: toggleStringInList(preferences.cuisines, c, 1) })}
                      aria-pressed={active}
                      className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                        active
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[#DE6B9C]">Kochstile &amp; Zubereitungsarten</p>
              <div className="flex flex-wrap gap-1.5">
                {COOKING_STYLE_OPTIONS.map((style) => {
                  const active = cookingStyles.includes(style);
                  return (
                    <button
                      key={style}
                      type="button"
                      onClick={() => onUpdatePreferences({ cookingStyles: toggleStringInList(cookingStyles, style) })}
                      aria-pressed={active}
                      className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                        active
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {style}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </details>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Unverträglichkeiten &amp; Ernährungs-Tags{dietaryTags.length > 0 ? ` (${dietaryTags.length} aktiv)` : ''}
          </summary>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {DIETARY_TAG_OPTIONS.map((tag) => {
              const active = dietaryTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onUpdatePreferences({ dietaryTags: toggleStringInList(dietaryTags, tag) })}
                  aria-pressed={active}
                  className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                    active
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </details>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Bevorzugte Lebensmittel &amp; Aromen{preferredFoods.length > 0 ? ` (${preferredFoods.length} aktiv)` : ''}
          </summary>
          <div className="mt-3 space-y-3">
            {preferredFoods.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pb-2 border-b border-[#F5EFF3]/[0.08]">
                {preferredFoods.map((food) => (
                  <span
                    key={food}
                    className="h-7 pl-2.5 pr-1 inline-flex items-center gap-1 rounded-md bg-[#6D214F] border border-[#C94B82] text-xs text-[#F5EFF3]"
                  >
                    {food}
                    <button
                      type="button"
                      onClick={() => onUpdatePreferences({ preferredFoods: preferredFoods.filter((f) => f !== food) })}
                      aria-label={`${food} entfernen`}
                      className="p-0.5 rounded hover:bg-[#F5EFF3]/15"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {PREFERRED_FOOD_GROUPS.map((group) => {
              const groupAllSelected = group.items.every((item) => preferredFoods.includes(item));
              return (
                <div key={group.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-[#DE6B9C]">{group.label}</p>
                    <button
                      type="button"
                      onClick={() => {
                        const next = groupAllSelected
                          ? preferredFoods.filter((f) => !group.items.includes(f))
                          : Array.from(new Set([...preferredFoods, ...group.items]));
                        onUpdatePreferences({ preferredFoods: next });
                      }}
                      className="text-[11px] text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      {groupAllSelected ? 'Gruppe abwählen' : 'Alle wählen'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.items.map((food) => {
                      const active = preferredFoods.includes(food);
                      return (
                        <button
                          key={food}
                          type="button"
                          onClick={() => onUpdatePreferences({ preferredFoods: toggleStringInList(preferredFoods, food) })}
                          aria-pressed={active}
                          className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                            active
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                          }`}
                        >
                          {food}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            <form onSubmit={handleAddCustomFood} className="flex flex-wrap gap-2 pt-1">
              <input
                type="text"
                aria-label="Eigene Lieblingszutat hinzufügen"
                value={customFoodDraft}
                onChange={(e) => setCustomFoodDraft(e.target.value)}
                placeholder="Eigene Zutat ergänzen (z. B. Koriander, Thai-Basilikum, Schwarzer Essig)"
                className="flex-1 min-w-[220px] h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
              <button
                type="submit"
                className="h-8 px-3 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3]"
              >
                <Plus className="w-3.5 h-3.5" />
                Hinzufügen
              </button>
            </form>
          </div>
        </details>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Lieblings-Milch &amp; Käse-Favoriten ({favoriteDairyMilk.length + favoriteCheeses.length} gewählt)
          </summary>
          <div className="mt-3 space-y-3">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[#DE6B9C]">Milch &amp; Pflanzendrink-Favoriten</p>
              <div className="flex flex-wrap gap-1.5">
                {MILK_FAVORITE_OPTIONS.map((milk) => {
                  const active = favoriteDairyMilk.includes(milk);
                  return (
                    <button
                      key={milk}
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({
                          favoriteDairyMilk: toggleStringInList(favoriteDairyMilk, milk),
                        })
                      }
                      aria-pressed={active}
                      className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                        active
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {milk}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[#DE6B9C]">Käse-Favoriten (auch für Anlass-Regeln)</p>
              <div className="flex flex-wrap gap-1.5">
                {CHEESE_FAVORITE_OPTIONS.map((cheese) => {
                  const active = favoriteCheeses.includes(cheese);
                  return (
                    <button
                      key={cheese}
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({
                          favoriteCheeses: toggleStringInList(favoriteCheeses, cheese),
                        })
                      }
                      aria-pressed={active}
                      className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                        active
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {cheese}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </details>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Anlass- &amp; Kombinations-Regeln ({occasionRules.filter((r) => r.enabled).length} aktiv — z. B. Parmesan → Nudelgerichte)
          </summary>
          <div className="mt-3 space-y-3">
            <p className="text-[11px] text-[#A896A3]">
              Lege fest, welches Produkt du zu welchem Koch-Anlass bevorzugst. Der Wochenplaner verknüpft passende Gerichte automatisch mit diesen Vorräten &amp; Angeboten.
            </p>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[#DE6B9C]">Schnell-Vorlagen</p>
              <div className="flex flex-wrap gap-1.5">
                {OCCASION_RULE_PRESETS.map((preset) => {
                  const exists = occasionRules.some(
                    (r) =>
                      r.product.toLowerCase() === preset.product.toLowerCase() &&
                      r.occasion.toLowerCase() === preset.occasion.toLowerCase()
                  );
                  return (
                    <button
                      key={`${preset.product}-${preset.occasion}`}
                      type="button"
                      disabled={exists}
                      onClick={() => {
                        const created: OccasionPreferenceRule = {
                          id: `occ-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                          product: preset.product,
                          occasion: preset.occasion,
                          category: preset.category,
                          enabled: true,
                        };
                        onUpdatePreferences({ occasionRules: [...occasionRules, created] });
                      }}
                      className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                        exists
                          ? 'bg-[#18121B] border-[#6EC494]/35 text-[#6EC494]'
                          : 'bg-[#241B28] border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer'
                      }`}
                    >
                      {exists ? `✓ ${preset.product} → ${preset.occasion}` : `+ ${preset.product} → ${preset.occasion}`}
                    </button>
                  );
                })}
              </div>
            </div>

            {occasionRules.length > 0 && (
              <ul className="divide-y divide-[#F5EFF3]/[0.07] border-t border-[#F5EFF3]/[0.08]">
                {occasionRules.map((rule) => (
                  <li key={rule.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={() =>
                          onUpdatePreferences({
                            occasionRules: occasionRules.map((r) =>
                              r.id === rule.id ? { ...r, enabled: !r.enabled } : r
                            ),
                          })
                        }
                        className="accent-[#C94B82]"
                      />
                      <span className={rule.enabled ? 'text-[#F5EFF3] font-medium' : 'text-[#A896A3] line-through'}>
                        {rule.product}
                      </span>
                      <span className="text-[#DE6B9C]">→ {rule.occasion}</span>
                      {rule.category && (
                        <span className="text-[11px] text-[#A896A3]">({rule.category})</span>
                      )}
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({
                          occasionRules: occasionRules.filter((r) => r.id !== rule.id),
                        })
                      }
                      aria-label={`Anlass-Regel ${rule.product} entfernen`}
                      className="p-1 text-[#A896A3] hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const prod = occProductDraft.trim();
                if (!prod) return;
                const created: OccasionPreferenceRule = {
                  id: `occ-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  product: prod,
                  occasion: occContextDraft,
                  enabled: true,
                };
                onUpdatePreferences({ occasionRules: [...occasionRules, created] });
                setOccProductDraft('');
              }}
              className="flex flex-wrap gap-2 pt-1"
            >
              <input
                type="text"
                aria-label="Produkt für Anlass-Regel"
                value={occProductDraft}
                onChange={(e) => setOccProductDraft(e.target.value)}
                placeholder="Produkt / Lieblingszutat (z. B. Grana Padano, Romana)"
                className="flex-1 min-w-[180px] h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
              <select
                aria-label="Anlass auswählen"
                value={occContextDraft}
                onChange={(e) => setOccContextDraft(e.target.value)}
                className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              >
                {OCCASION_CONTEXT_OPTIONS.map((ctx) => (
                  <option key={ctx} value={ctx}>
                    {ctx}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="h-8 px-3 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3]"
              >
                <Plus className="w-3.5 h-3.5" />
                Regel speichern
              </button>
            </form>
          </div>
        </details>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Weitere Koch- &amp; Planungsregeln (Schärfe, Nährwerte, Abwasch, Frühstück, Wiederholung)
          </summary>
          <div className="mt-3 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="pref-nutrition" className="block text-xs text-[#CFC1CB] mb-1">
                  Ernährungs-Fokus im Planer
                </label>
                <select
                  id="pref-nutrition"
                  value={preferences.nutritionFocus ?? 'balanced'}
                  onChange={(e) =>
                    onUpdatePreferences({ nutritionFocus: e.target.value as NutritionFocus })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                >
                  {NUTRITION_FOCUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pref-dishwashing" className="block text-xs text-[#CFC1CB] mb-1">
                  Abwasch-Aufwand
                </label>
                <select
                  id="pref-dishwashing"
                  value={preferences.dishwashingTolerance ?? 'balanced'}
                  onChange={(e) =>
                    onUpdatePreferences({
                      dishwashingTolerance: e.target.value as DishwashingTolerance,
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                >
                  {DISHWASHING_TOLERANCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pref-morning-habit" className="block text-xs text-[#CFC1CB] mb-1">
                  Morgen-Gewohnheit (Frühstück)
                </label>
                <select
                  id="pref-morning-habit"
                  value={preferences.morningHabit ?? 'quick_sweet'}
                  onChange={(e) =>
                    onUpdatePreferences({ morningHabit: e.target.value as MorningHabit })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                >
                  {MORNING_HABIT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="pref-spice" className="block text-xs text-[#CFC1CB] mb-1">
                  Schärfegrad
                </label>
                <select
                  id="pref-spice"
                  value={preferences.spiceLevel ?? 'mittel'}
                  onChange={(e) => onUpdatePreferences({ spiceLevel: e.target.value as SpiceLevel })}
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                >
                  {SPICE_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pref-skill" className="block text-xs text-[#CFC1CB] mb-1">
                  Koch-Erfahrung
                </label>
                <select
                  id="pref-skill"
                  value={preferences.skillLevel ?? 'alltag'}
                  onChange={(e) => onUpdatePreferences({ skillLevel: e.target.value as SkillLevel })}
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                >
                  {SKILL_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pref-weekend-time" className="block text-xs text-[#CFC1CB] mb-1">
                  Max. Kochzeit Wochenende (Min.)
                </label>
                <input
                  id="pref-weekend-time"
                  type="number"
                  min="15"
                  max="240"
                  step="5"
                  value={preferences.weekendMaxPrepMinutes ?? 60}
                  onChange={(e) =>
                    onUpdatePreferences({
                      weekendMaxPrepMinutes: Math.max(15, Number.parseInt(e.target.value, 10) || 60),
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="pref-open-days" className="block text-xs text-[#CFC1CB] mb-1">
                  Haltbarkeit nach Öffnen (Standard-Tage)
                </label>
                <input
                  id="pref-open-days"
                  type="number"
                  min="1"
                  max="180"
                  value={preferences.defaultOpenShelfLifeDays ?? 5}
                  onChange={(e) =>
                    onUpdatePreferences({
                      defaultOpenShelfLifeDays: Math.max(1, Number.parseInt(e.target.value, 10) || 5),
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
              <div>
                <label htmlFor="pref-warn-days" className="block text-xs text-[#CFC1CB] mb-1">
                  Frühwarnung vor Ablauf (Tage)
                </label>
                <input
                  id="pref-warn-days"
                  type="number"
                  min="1"
                  max="30"
                  value={preferences.expiryWarningDays ?? 5}
                  onChange={(e) =>
                    onUpdatePreferences({
                      expiryWarningDays: Math.max(1, Number.parseInt(e.target.value, 10) || 5),
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="pref-repeat-limit" className="block text-xs text-[#CFC1CB] mb-1">
                  Max. Wiederholungen / Woche
                </label>
                <input
                  id="pref-repeat-limit"
                  type="number"
                  min="1"
                  max="5"
                  value={preferences.weeklyRepeatLimit ?? 2}
                  onChange={(e) =>
                    onUpdatePreferences({
                      weeklyRepeatLimit: Math.max(1, Math.min(5, Number.parseInt(e.target.value, 10) || 2)),
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[#CFC1CB] cursor-pointer sm:pt-5">
                <input
                  type="checkbox"
                  checked={preferences.planLeftovers ?? true}
                  onChange={(e) => onUpdatePreferences({ planLeftovers: e.target.checked })}
                  className="accent-[#C94B82]"
                />
                Reste / Vorkochen einplanen
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[#CFC1CB] cursor-pointer sm:pt-5">
                <input
                  type="checkbox"
                  checked={preferences.assumeBasicPantry ?? true}
                  onChange={(e) => onUpdatePreferences({ assumeBasicPantry: e.target.checked })}
                  className="accent-[#C94B82]"
                />
                Salz, Pfeffer &amp; Öl voraussetzen
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[#CFC1CB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(preferences.strictBudgetEnforcement)}
                  onChange={(e) => onUpdatePreferences({ strictBudgetEnforcement: e.target.checked })}
                  className="accent-[#C94B82]"
                />
                Wochenbudget strikt einhalten
              </label>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#F5EFF3]/[0.07]">
              <p className="text-xs text-[#CFC1CB]">Eigene Vorrats-Tags</p>
              {customTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {customTags.map((tag) => (
                    <span
                      key={tag}
                      className="h-7 pl-2.5 pr-1 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 text-xs text-[#F5EFF3]"
                    >
                      {tag}
                      <button
                        type="button"
                        onClick={() => onUpdatePreferences({ customTags: customTags.filter((t) => t !== tag) })}
                        aria-label={`Tag ${tag} entfernen`}
                        className="p-0.5 rounded hover:bg-[#F5EFF3]/15 text-[#A896A3] hover:text-[#F5EFF3]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <form onSubmit={handleAddCustomTag} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  aria-label="Eigenen Vorrats-Tag anlegen"
                  value={customTagDraft}
                  onChange={(e) => setCustomTagDraft(e.target.value)}
                  placeholder="z. B. Go Asia, Gäste, Schnell"
                  className="flex-1 min-w-[200px] h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                />
                <button
                  type="submit"
                  className="h-8 px-3 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tag anlegen
                </button>
              </form>
            </div>
          </div>
        </details>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="pref-region" className="block text-xs text-[#CFC1CB] mb-1">
              Region / Supermarkt-Hinweis
            </label>
            <input
              id="pref-region"
              type="text"
              value={preferences.locationHint}
              onChange={(e) => onUpdatePreferences({ locationHint: e.target.value })}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
            />
          </div>
          <div>
            <label htmlFor="pref-dislikes" className="block text-xs text-[#CFC1CB] mb-1">
              Abneigungen / Allergien (Freitext)
            </label>
            <input
              id="pref-dislikes"
              type="text"
              value={preferences.dislikes}
              onChange={(e) => onUpdatePreferences({ dislikes: e.target.value })}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
            />
          </div>
        </div>
      </section>

      {/* Kitchen Equipment */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3] tabular-nums">
              Küchenausstattung ({equipmentActive} von {equipmentTotal} aktiv)
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Ohne „Küchenwaage“ zeigen Rezepte automatisch Haushaltsmaße (EL, Tassen, Stück).
            </p>
          </div>
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#A896A3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Küchengeräte durchsuchen"
              value={equipSearch}
              onChange={(e) => setEquipSearch(e.target.value)}
              placeholder="Gerät suchen (z. B. Wok, Airfryer) …"
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#F5EFF3]"
            />
          </div>
        </div>

        <div className="space-y-2.5">
          {EQUIPMENT_GROUPS.map((group, idx) => {
            const visibleItems = equipQuery
              ? group.items.filter((name) => name.toLowerCase().includes(equipQuery))
              : group.items;
            if (visibleItems.length === 0) return null;
            const activeInGroup = group.items.filter((name) => Boolean(equipment[name])).length;
            const isDefaultOpen = idx === 0;
            if (isDefaultOpen && !equipQuery) {
              return (
                <div key={group.id} className="space-y-2">
                  <p className="text-xs font-medium text-[#CFC1CB] tabular-nums">
                    {group.label} ({activeInGroup}/{group.items.length})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {visibleItems.map((name) => (
                      <label
                        key={name}
                        className="flex items-center gap-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-3 py-2 text-xs text-[#F5EFF3] cursor-pointer hover:border-[#C94B82]/40"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(equipment[name])}
                          onChange={() => onToggleEquipment(name)}
                          className="accent-[#C94B82]"
                        />
                        <span>{name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            }
            return (
              <details
                key={group.id}
                open={Boolean(equipQuery) || undefined}
                className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5"
              >
                <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer tabular-nums flex items-center justify-between gap-2">
                  <span>
                    {group.label} ({activeInGroup}/{group.items.length})
                  </span>
                </summary>
                <div className="mt-2 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const nextVal = activeInGroup < group.items.length;
                      if (onSetEquipmentItems) {
                        const patch: Record<string, boolean> = {};
                        for (const item of group.items) patch[item] = nextVal;
                        onSetEquipmentItems(patch);
                      } else {
                        for (const item of group.items) {
                          if (Boolean(equipment[item]) !== nextVal) {
                            onToggleEquipment(item);
                          }
                        }
                      }
                    }}
                    className="text-[11px] text-[#DE6B9C] hover:underline cursor-pointer"
                  >
                    {activeInGroup === group.items.length ? 'Alle abwählen' : 'Alle in Gruppe aktivieren'}
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {visibleItems.map((name) => (
                    <label
                      key={name}
                      className="flex items-center gap-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-3 py-2 text-xs text-[#F5EFF3] cursor-pointer hover:border-[#C94B82]/40"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(equipment[name])}
                        onChange={() => onToggleEquipment(name)}
                        className="accent-[#C94B82]"
                      />
                      <span>{name}</span>
                    </label>
                  ))}
                </div>
              </details>
            );
          })}

          {customEquipmentKeys.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-medium text-[#DE6B9C]">Eigene Geräte</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {customEquipmentKeys
                  .filter((k) => !equipQuery || k.toLowerCase().includes(equipQuery))
                  .map((name) => (
                    <label
                      key={name}
                      className="flex items-center gap-2.5 rounded-lg bg-[#241B28] border border-[#C94B82]/30 px-3 py-2 text-xs text-[#F5EFF3] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(equipment[name])}
                        onChange={() => onToggleEquipment(name)}
                        className="accent-[#C94B82]"
                      />
                      <span>{name}</span>
                    </label>
                  ))}
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleAddCustomEquipment} className="flex flex-wrap gap-2 pt-1">
          <input
            type="text"
            aria-label="Eigenes Küchengerät hinzufügen"
            value={customEquipDraft}
            onChange={(e) => setCustomEquipDraft(e.target.value)}
            placeholder="Eigenes Gerät ergänzen (z. B. Nudelmaschine, Thermomix, Hotpot-Topf)"
            className="flex-1 min-w-[220px] h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
          />
          <button
            type="submit"
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
          >
            <Plus className="w-3.5 h-3.5" />
            Gerät hinzufügen
          </button>
        </form>
      </section>

      {/* Exclusion Rules */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F5EFF3]">
            Ausschlussregeln ({excludedRules.length})
          </h2>
          {excludedRules.length > 1 && (
            <SortControl
              id="rules-sort"
              label="Ausschlussregeln sortieren"
              options={RULE_SORT_OPTIONS}
              value={ruleSort}
              direction={ruleSortDir}
              onChangeValue={setRuleSort}
              onToggleDirection={() => setRuleSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            />
          )}
        </div>
        <form onSubmit={handleAddRule} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            aria-label="Zutat oder Gericht ausschließen"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="z. B. Pilze, Rosenkohl"
            className="sm:col-span-5 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
          />
          <select
            aria-label="Ausschluss-Modus"
            value={mode}
            onChange={(e) => setMode(e.target.value as ExcludedRule['mode'])}
            className="sm:col-span-3 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
          >
            <option value="never">Dauerhaft ausschließen</option>
            <option value="snooze">Pausieren bis Datum</option>
            <option value="max_per_week">Max. pro Woche</option>
          </select>
          <input
            type={mode === 'snooze' ? 'date' : 'text'}
            aria-label="Wert für Ausschlussregel"
            disabled={mode === 'never'}
            value={param}
            onChange={(e) => setParam(e.target.value)}
            placeholder={mode === 'max_per_week' ? 'z. B. 1' : '—'}
            className="sm:col-span-2 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] disabled:opacity-40"
          />
          <button
            type="submit"
            className="sm:col-span-2 h-9 inline-flex items-center justify-center gap-1 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
          >
            <Plus className="w-3.5 h-3.5" />
            Regel anlegen
          </button>
        </form>
        <ul className="divide-y divide-[#F5EFF3]/[0.07] text-sm">
          {sortedRules.map((rule) => (
            <li key={rule.id} className="py-2 flex items-center justify-between gap-2">
              <span className="text-[#F5EFF3]">
                {rule.itemName}{' '}
                <span className="text-xs text-[#A896A3]">
                  ·{' '}
                  {rule.mode === 'never'
                    ? 'dauerhaft'
                    : rule.mode === 'snooze'
                      ? `pausiert bis ${rule.snoozeUntil}`
                      : `max. ${rule.maxPerWeek}× pro Woche`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onDeleteExcluded(rule.id)}
                aria-label={`Regel ${rule.itemName} löschen`}
                className="p-1 text-[#A896A3] hover:text-[#E66A6A]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
          </section>
        </div>
      )}

      {/* SUB-TAB 3: Vorrat, Dosen & Regeln */}
      {activeSubTab === 'storage' && (
        <div className="space-y-6">
          {/* Grundvorrats-Regeln (Staples) */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#DE6B9C]" />
                  Grundvorrats- &amp; Haushaltsregeln ({stapleRules.length})
                </h2>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  Küche, Haarpflege, Bad &amp; Haushalt mit Mindestbestand, Lieblingssorte und Angebots-/Sofort-Nachkaufregel.
                </p>
              </div>
            </div>

            {onUpdateStapleRules && (
              <form onSubmit={handleAddStaple} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={stapleName}
                  onChange={(e) => setStapleName(e.target.value)}
                  placeholder="Artikel (z. B. Olivenöl, Shampoo, Toilettenpapier)"
                  className="sm:col-span-3 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
                />
                <select
                  aria-label="Bereich"
                  value={stapleGroup}
                  onChange={(e) => {
                    const g = e.target.value as StapleGroup;
                    setStapleGroup(g);
                    if (g === 'haarpflege_bad') setStapleCat('Haushalt & Drogerie');
                    else if (g === 'reinigung_papier') setStapleCat('Küche & Non-Food');
                  }}
                  className="sm:col-span-2 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                >
                  {STAPLE_GROUP_META.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.shortLabel}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={stapleVariant}
                  onChange={(e) => setStapleVariant(e.target.value)}
                  placeholder="Lieblingssorte (opt.)"
                  className="sm:col-span-2 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                />
                <input
                  type="number"
                  min={1}
                  max={20}
                  aria-label="Mindestbestand"
                  value={stapleMinQty}
                  onChange={(e) => setStapleMinQty(Math.max(1, Number(e.target.value) || 1))}
                  className="sm:col-span-1 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
                />
                <input
                  type="text"
                  value={stapleAmount}
                  onChange={(e) => setStapleAmount(e.target.value)}
                  placeholder="Menge"
                  className="sm:col-span-1 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                />
                <select
                  aria-label="Nachkaufregel"
                  value={stapleBuyStrategy}
                  onChange={(e) => setStapleBuyStrategy(e.target.value as StapleBuyStrategy)}
                  className="sm:col-span-2 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                >
                  <option value="only_offer">Nur Angebot</option>
                  <option value="always_when_low">Sofort wenn leer</option>
                </select>
                <div className="sm:col-span-1 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setStapleLiked((v) => !v)}
                    aria-pressed={stapleLiked}
                    title="Als Favorit merken"
                    className={`h-9 w-9 rounded-lg border inline-flex items-center justify-center shrink-0 cursor-pointer ${
                      stapleLiked
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#A896A3]'
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${stapleLiked ? 'fill-current' : ''}`} />
                  </button>
                  <button
                    type="submit"
                    className="flex-1 h-9 px-2 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            )}

            {stapleRules.length > 0 && (
              <ul className="divide-y divide-[#F5EFF3]/[0.07] text-xs">
                {stapleRules.map((rule) => {
                  const group = inferStapleGroup(rule.name, rule.category, rule.group);
                  const groupShort =
                    STAPLE_GROUP_META.find((m) => m.id === group)?.shortLabel ?? 'Vorrat';
                  const strategy = rule.buyStrategy ?? 'only_offer';
                  return (
                    <li key={rule.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={() =>
                            onUpdateStapleRules?.(
                              stapleRules.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r))
                            )
                          }
                          className="accent-[#C94B82]"
                        />
                        <span className={`font-medium ${rule.enabled ? 'text-[#F5EFF3]' : 'text-[#A896A3] line-through'}`}>
                          {rule.name}
                        </span>
                        {rule.preferredVariant && (
                          <span className="text-[#CFC1CB]">({rule.preferredVariant})</span>
                        )}
                        <span className="text-[#A896A3] tabular-nums">
                          · {groupShort} · min. {rule.minQuantity} × {rule.defaultAmount}
                          {rule.preferredStore ? ` · ${rule.preferredStore}` : ''}
                        </span>
                      </label>
                      {onUpdateStapleRules && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateStapleRules(
                                stapleRules.map((r) => (r.id === rule.id ? { ...r, liked: !r.liked } : r))
                              )
                            }
                            aria-label={`Favorit für ${rule.name} umschalten`}
                            className={`h-7 w-7 rounded border inline-flex items-center justify-center cursor-pointer ${
                              rule.liked
                                ? 'bg-[#241B28] border-[#C94B82]/50 text-[#F092BA]'
                                : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F092BA]'
                            }`}
                          >
                            <Heart className={`w-3 h-3 ${rule.liked ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateStapleRules(
                                stapleRules.map((r) =>
                                  r.id === rule.id
                                    ? {
                                        ...r,
                                        buyStrategy:
                                          strategy === 'only_offer' ? 'always_when_low' : 'only_offer',
                                      }
                                    : r
                                )
                              )
                            }
                            className={`h-7 px-2 rounded border text-[11px] cursor-pointer ${
                              strategy === 'always_when_low'
                                ? 'bg-[#241B28] border-[#6EC494]/40 text-[#6EC494]'
                                : 'bg-[#241B28] border-[#E4B45C]/35 text-[#E4B45C]'
                            }`}
                          >
                            {strategy === 'always_when_low' ? 'Sofort' : 'Angebot'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateStapleRules(stapleRules.filter((r) => r.id !== rule.id))}
                            aria-label={`Grundvorratsregel ${rule.name} löschen`}
                            className="p-1 text-[#A896A3] hover:text-[#E66A6A]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Eigene Vorrats-Kategorien & Sparziel */}
            <div className="pt-3 border-t border-[#F5EFF3]/10 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#F5EFF3]">Eigene Vorrats-Labels / Unterkategorien</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customInvCatDraft}
                    onChange={(e) => setCustomInvCatDraft(e.target.value)}
                    placeholder="z. B. Fermente, Babybedarf, Backzutaten"
                    className="flex-1 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = customInvCatDraft.trim();
                      if (!clean) return;
                      const prevList = preferences.customInventoryCategories ?? [];
                      if (!prevList.includes(clean)) {
                        onUpdatePreferences({ customInventoryCategories: [...prevList, clean] });
                      }
                      setCustomInvCatDraft('');
                    }}
                    className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3]"
                  >
                    + Label
                  </button>
                </div>
                {(preferences.customInventoryCategories ?? []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {(preferences.customInventoryCategories ?? []).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() =>
                          onUpdatePreferences({
                            customInventoryCategories: (preferences.customInventoryCategories ?? []).filter(
                              (c) => c !== cat
                            ),
                          })
                        }
                        className="h-7 px-2.5 rounded-md bg-[#6D214F]/35 border border-[#C94B82]/40 text-[11px] text-[#F5EFF3] inline-flex items-center gap-1"
                      >
                        {cat}
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1 text-xs">
                  <span className="text-[#A896A3]">Monats-Sparziel (€)</span>
                  <input
                    type="number"
                    min={5}
                    step={5}
                    value={preferences.monthlySavingsGoalEur ?? 65}
                    onChange={(e) =>
                      onUpdatePreferences({ monthlySavingsGoalEur: Math.max(5, Number(e.target.value) || 5) })
                    }
                    className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-[#A896A3]">Referenz Auswärtsessen (€)</span>
                  <input
                    type="number"
                    min={3}
                    step={0.5}
                    value={preferences.eatingOutBaselineEur ?? 12.5}
                    onChange={(e) =>
                      onUpdatePreferences({ eatingOutBaselineEur: Math.max(3, Number(e.target.value) || 12.5) })
                    }
                    className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Vorratsdosen (500 ml Tupperware), Stauraum & Kochrhythmus */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Box className="w-4 h-4 text-[#DE6B9C]" />
              Vorratsdosen, Stauraum &amp; Kochrhythmus
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Standardmäßig auf 1 Person, Batch-Cooking und 500-ml-Tupperware (80 % Füllmenge im Gefrierfach) eingestellt.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-[#CFC1CB]">Bevorzugter Kochrhythmus</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {(Object.keys(COOKING_RHYTHM_LABELS) as CookingRhythm[]).map((r) => {
              const active = cookingRhythm === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => onUpdatePreferences({ cookingRhythm: r })}
                  className={`rounded-lg border p-2.5 text-left transition-colors ${
                    active
                      ? 'border-[#C94B82] bg-[#6D214F]/45 text-[#F5EFF3]'
                      : 'border-[#F5EFF3]/10 bg-[#18121B] text-[#CFC1CB] hover:border-[#F5EFF3]/25'
                  }`}
                >
                  <div className="text-xs font-semibold">{COOKING_RHYTHM_LABELS[r].label}</div>
                  <div className="mt-0.5 text-[11px] text-[#A896A3] leading-snug">
                    {COOKING_RHYTHM_LABELS[r].hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-[#F5EFF3]/[0.08] pt-4">
          <div className="space-y-1.5">
            <label htmlFor="store-dry" className="block text-xs text-[#CFC1CB]">
              Trockenvorrat (Langzeit)
            </label>
            <select
              id="store-dry"
              value={storageProfile.dry}
              onChange={(e) =>
                onUpdatePreferences({
                  storageProfile: { ...storageProfile, dry: e.target.value as StorageProfile['dry'] },
                })
              }
              className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
            >
              {(['small', 'medium', 'large'] as const).map((t) => (
                <option key={t} value={t}>
                  {STORAGE_TIER_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="store-fridge" className="block text-xs text-[#CFC1CB]">
              Kühlschrank · max. Dosen
            </label>
            <div className="grid grid-cols-[1fr_72px] gap-1.5">
              <select
                id="store-fridge"
                value={storageProfile.fridge}
                onChange={(e) =>
                  onUpdatePreferences({
                    storageProfile: { ...storageProfile, fridge: e.target.value as StorageProfile['fridge'] },
                  })
                }
                className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                {(['small', 'medium', 'large'] as const).map((t) => (
                  <option key={t} value={t}>
                    {STORAGE_TIER_LABELS[t]}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                max={60}
                aria-label="Maximale Dosen im Kühlschrank"
                value={storageProfile.fridgeMaxBoxes}
                onChange={(e) =>
                  onUpdatePreferences({
                    storageProfile: { ...storageProfile, fridgeMaxBoxes: Math.max(0, Number(e.target.value) || 0) },
                  })
                }
                className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="store-freezer" className="block text-xs text-[#CFC1CB]">
              Gefrierfach · max. Dosen
            </label>
            <div className="grid grid-cols-[1fr_72px] gap-1.5">
              <select
                id="store-freezer"
                value={storageProfile.freezer}
                onChange={(e) =>
                  onUpdatePreferences({
                    storageProfile: { ...storageProfile, freezer: e.target.value as StorageProfile['freezer'] },
                  })
                }
                className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                {(['tiny', 'small', 'medium', 'large'] as const).map((t) => (
                  <option key={t} value={t}>
                    {STORAGE_TIER_LABELS[t]}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                max={60}
                aria-label="Maximale Dosen im Gefrierfach"
                value={storageProfile.freezerMaxBoxes}
                onChange={(e) =>
                  onUpdatePreferences({
                    storageProfile: { ...storageProfile, freezerMaxBoxes: Math.max(0, Number(e.target.value) || 0) },
                  })
                }
                className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="space-y-2.5 border-t border-[#F5EFF3]/[0.08] pt-4">
          <span className="block text-xs font-medium text-[#CFC1CB]">Deine Tupperware / Vorratsdosen</span>
          <div className="divide-y divide-[#F5EFF3]/[0.07]">
            {containers.map((box) => (
              <div key={box.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-medium text-[#F5EFF3]">{box.label}</span>{' '}
                  <span className="text-[#A896A3] tabular-nums">({box.volumeMl} ml)</span>
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-[#A896A3]">
                    {(
                      [
                        ['freezerSafe', 'Gefrierfach'],
                        ['microwaveSafe', 'Mikrowelle'],
                        ['leakProof', 'Auslaufsicher'],
                      ] as const
                    ).map(([flag, lbl]) => (
                      <label key={flag} className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={box[flag]}
                          onChange={(e) => updateContainer(box.id, { [flag]: e.target.checked })}
                          className="accent-[#C94B82]"
                        />
                        {lbl}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    aria-label={`Anzahl ${box.label}`}
                    value={box.count}
                    onChange={(e) => updateContainer(box.id, { count: Math.max(0, Number(e.target.value) || 0) })}
                    className="h-8 w-16 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
                  />
                  <span className="text-[#A896A3]">Stk.</span>
                  {containers.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeContainer(box.id)}
                      aria-label={`${box.label} entfernen`}
                      className="p-1 text-[#A896A3] hover:text-[#E66A6A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
            <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
              Weitere Dosengröße hinzufügen
            </summary>
            <form onSubmit={handleAddContainer} className="mt-3 grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={newBoxLabel}
                onChange={(e) => setNewBoxLabel(e.target.value)}
                placeholder="Bezeichnung (z. B. Glasbox 900 ml)"
                className="sm:col-span-5 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
              <input
                type="number"
                min={50}
                max={10000}
                step={50}
                value={newBoxVol}
                onChange={(e) => setNewBoxVol(Number(e.target.value) || 500)}
                aria-label="Volumen in ml"
                className="sm:col-span-3 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
              />
              <input
                type="number"
                min={1}
                max={100}
                value={newBoxCount}
                onChange={(e) => setNewBoxCount(Number(e.target.value) || 1)}
                aria-label="Stückzahl"
                className="sm:col-span-2 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
              />
              <button
                type="submit"
                className="sm:col-span-2 h-9 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
              >
                + Dose
              </button>
              <div className="sm:col-span-12 flex flex-wrap gap-2 pt-1 text-[11px]">
                {CONTAINER_PRESETS.map((p) => (
                  <button
                    key={p.volumeMl}
                    type="button"
                    onClick={() => {
                      setNewBoxLabel(p.label);
                      setNewBoxVol(p.volumeMl);
                    }}
                    className="text-[#DE6B9C] hover:underline"
                  >
                    {p.volumeMl} ml
                  </button>
                ))}
              </div>
            </form>
          </details>

          <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
            <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer tabular-nums">
              Angebots-Vorrat &amp; Rabatt-Schwellen (Trocken ab −{stockUpStrategy.minDryDiscountPercent} % · Frisch ab −
              {stockUpStrategy.minFreshDiscountPercent} %)
            </summary>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#A896A3]">Strategie</span>
                <select
                  value={stockUpStrategy.mode}
                  onChange={(e) =>
                    onUpdatePreferences({
                      stockUpStrategy: { ...stockUpStrategy, mode: e.target.value as StockUpMode },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-[#F5EFF3]"
                >
                  <option value="aggressive_dry">Stark auf Trockenvorrat</option>
                  <option value="balanced">Ausgewogen</option>
                  <option value="minimal">Zurückhaltend</option>
                  <option value="off">Aus</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[#A896A3]">Monats-Reserve (%)</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={stockUpStrategy.monthlyReservePercent}
                  onChange={(e) =>
                    onUpdatePreferences({
                      stockUpStrategy: {
                        ...stockUpStrategy,
                        monthlyReservePercent: Math.max(0, Math.min(60, Number(e.target.value) || 0)),
                      },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-[#F5EFF3] tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A896A3]">Trocken ab (% Rabatt)</span>
                <input
                  type="number"
                  min={5}
                  max={70}
                  value={stockUpStrategy.minDryDiscountPercent}
                  onChange={(e) =>
                    onUpdatePreferences({
                      stockUpStrategy: {
                        ...stockUpStrategy,
                        minDryDiscountPercent: Math.max(5, Math.min(70, Number(e.target.value) || 20)),
                      },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-[#F5EFF3] tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A896A3]">Frisch ab (% Rabatt)</span>
                <input
                  type="number"
                  min={15}
                  max={80}
                  value={stockUpStrategy.minFreshDiscountPercent}
                  onChange={(e) =>
                    onUpdatePreferences({
                      stockUpStrategy: {
                        ...stockUpStrategy,
                        minFreshDiscountPercent: Math.max(15, Math.min(80, Number(e.target.value) || 35)),
                      },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-[#F5EFF3] tabular-nums"
                />
              </label>
            </div>
          </details>
        </div>
      </section>

      {/* Saved Detailed Kitchen Appliances (captured on phone) */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#DE6B9C]" />
              Erfasste Geräte mit Details ({appliances.length})
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Neue Geräte fotografierst du direkt im Handy-Modus unter „Gerät“ — eindeutige Geräte werden per 1-Tipp bestätigt, Größen bei Bedarf erfragt oder geschätzt.
            </p>
          </div>
          {onSwitchToMobile && (
            <button
              type="button"
              onClick={onSwitchToMobile}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-[#F5EFF3]/12 bg-[#18121B] hover:border-[#C94B82]/50 text-xs text-[#F5EFF3]"
            >
              <Smartphone className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Handy koppeln
            </button>
          )}
        </div>
        {appliances.length === 0 ? (
          <p className="text-xs text-[#A896A3]">Noch keine Gerätedetails hinterlegt.</p>
        ) : (
          <ul className="divide-y divide-[#F5EFF3]/[0.07] text-xs">
            {appliances.map((ap) => (
              <li key={ap.id} className="py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#F5EFF3]">
                    {ap.name}{' '}
                    <span className="text-xs font-normal text-[#A896A3]">· {ap.category}</span>
                  </p>
                  {ap.specs.length > 0 && (
                    <p className="mt-0.5 text-[#CFC1CB]">
                      {ap.specs.map((s, idx) => (
                        <React.Fragment key={s.key}>
                          {idx > 0 ? ' · ' : ''}
                          {s.label}: {s.value}
                          {s.estimated ? <span className="text-[#E4B45C]"> (geschätzt)</span> : null}
                        </React.Fragment>
                      ))}
                    </p>
                  )}
                  {ap.notes && <p className="mt-0.5 text-[#A896A3]">{ap.notes}</p>}
                </div>
                {onDeleteAppliance && (
                  <button
                    type="button"
                    onClick={() => onDeleteAppliance(ap.id)}
                    aria-label={`${ap.name} löschen`}
                    className="p-1 text-[#A896A3] hover:text-[#E66A6A]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
          </section>
        </div>
      )}

      {/* SUB-TAB 5: Datenschutz & Datenverwaltung */}
      {activeSubTab === 'privacy' && (
        <div className="space-y-6">
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#DE6B9C]" />
                Datenschutz &amp; Privatsphäre
              </h2>
              <p className="text-xs text-[#A896A3] mt-0.5">
                Alle Vorrats-, Bon- und Budgetdaten bleiben standardmäßig 100 % lokal. Hier steuerst du Sichtbarkeit, Bereichstrennung und Aufbewahrung.
              </p>
            </div>

            <div className="rounded-lg border border-[#F5EFF3]/[0.07] bg-[#161119]/60 divide-y divide-[#F5EFF3]/[0.07] text-xs">
              <label className="px-3.5 py-3 flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <p className="font-semibold text-[#F5EFF3]">Euro-Beträge auf Übersicht verbergen</p>
                  <p className="text-[11px] text-[#A896A3] mt-0.5">
                    Maskiert Budget- und Ersparniszahlen auf der Startseite („••• €“).
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={privacy.maskAmountsOnHome}
                  onChange={(e) => updatePrivacy({ maskAmountsOnHome: e.target.checked })}
                  className="mt-0.5 accent-[#C94B82] shrink-0"
                />
              </label>

              <label className="px-3.5 py-3 flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <p className="font-semibold text-[#F5EFF3]">Notizen im Ausgabenbuch ausblenden</p>
                  <p className="text-[11px] text-[#A896A3] mt-0.5">
                    Zeigt nur Markt, Kategorie und Betrag ohne persönliche Bemerkungen.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={privacy.hideSensitiveNotes}
                  onChange={(e) => updatePrivacy({ hideSensitiveNotes: e.target.checked })}
                  className="mt-0.5 accent-[#C94B82] shrink-0"
                />
              </label>

              <label className="px-3.5 py-3 flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <p className="font-semibold text-[#F5EFF3]">Strikter Lokal-Modus (keine externen Bildabrufe)</p>
                  <p className="text-[11px] text-[#A896A3] mt-0.5">
                    Nutzt ausschließlich lokale Studio-Fotos, eigene Uploads und lokale Katalogdaten.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={privacy.localOnlyStrict}
                  onChange={(e) =>
                    updatePrivacy({
                      localOnlyStrict: e.target.checked,
                      excludeExternalImageEnrichment: e.target.checked,
                    })
                  }
                  className="mt-0.5 accent-[#C94B82] shrink-0"
                />
              </label>

              <div className="px-3.5 py-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#F5EFF3]">Standard-Bereich</span>
                  <select
                    aria-label="Standard-Bereich"
                    value={privacy.defaultScope}
                    onChange={(e) => updatePrivacy({ defaultScope: e.target.value as ScopeMode })}
                    className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                  >
                    <option value="household">Haushalt</option>
                    <option value="private">Privat</option>
                  </select>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#CFC1CB]">Kassenbons älter als (Tage, 0 = behalten)</span>
                  <input
                    type="number"
                    min={0}
                    max={3650}
                    step={30}
                    aria-label="Aufbewahrung Kassenbons in Tagen"
                    value={privacy.autoPurgeReceiptsDays}
                    onChange={(e) =>
                      updatePrivacy({ autoPurgeReceiptsDays: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-20 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </div>
              </div>

              <label className="px-3.5 py-3 flex items-start justify-between gap-3 cursor-pointer">
                <div className="space-y-1">
                  <p className="font-semibold text-[#F5EFF3]">
                    Gerätespeicher minimal halten (Server-First Thin Client)
                  </p>
                  <p className="text-[11px] text-[#A896A3]">
                    Verlauf, Bons, Feeds &amp; Bildcaches bleiben auf deinem Server; lokal liegt nur der Offline-Kern.
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-3 text-[11px] text-[#CFC1CB] tabular-nums">
                    <span>
                      Aktuell belegt: <strong className="text-[#F5EFF3]">{storageSummary.totalKb} KB</strong>
                    </span>
                    <span>Snapshot: {storageSummary.snapshotKb} KB</span>
                    <span>Bild/Katalog-Cache: {storageSummary.imageCacheKb} KB</span>
                    <span>Offline-Queue: {storageSummary.queueKb} KB</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        handleClearLocalDeviceCaches();
                      }}
                      className="px-2.5 py-1 rounded-md border border-[#F5EFF3]/15 bg-[#241B28] hover:border-[#C94B82]/50 text-[#F5EFF3] cursor-pointer"
                    >
                      Geräte-Cache leeren
                    </button>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={privacy.lowDeviceStorage !== false}
                  onChange={(e) => updatePrivacy({ lowDeviceStorage: e.target.checked })}
                  className="mt-0.5 accent-[#C94B82] shrink-0"
                />
              </label>
            </div>
          </section>

          {/* Data Export / Import / Selective Cleanup */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                <Database className="w-4 h-4 text-[#DE6B9C]" />
                Datenportabilität, Backup &amp; Bereinigung
              </h2>
              <p className="text-xs text-[#A896A3] mt-0.5">
                Exportiere deine kompletten Daten als JSON-Sicherung oder CSV-Tabellen und bereinige gezielt einzelne Verläufe.
              </p>
            </div>

            {dataMsg && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs ${
                  dataMsg.ok
                    ? 'bg-[#6EC494]/15 border-[#6EC494]/40 text-[#9CE3B8]'
                    : 'bg-[#E66A6A]/15 border-[#E66A6A]/40 text-[#F5B5B5]'
                }`}
              >
                {dataMsg.text}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {serverMode && (
                <button
                  type="button"
                  disabled={accountExportBusy}
                  onClick={() => void handleServerAccountExport()}
                  className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {accountExportBusy ? 'Exportiere …' : 'DSGVO Server-Export (.json)'}
                </button>
              )}
              {fullState && (
                <button
                  type="button"
                  onClick={() => void handleExportVerifiedBackup()}
                  className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Voll-Backup (.json · SHA-256)
                </button>
              )}

              <input
                ref={verifyInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleVerifyBackupFile(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => verifyInputRef.current?.click()}
                className="h-9 px-3.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#6EC494]/60 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#6EC494]" />
                Integrität prüfen (.json)
              </button>

              {onImportStateJson && !serverMode && (
                <>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => void handleJsonImportFile(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => importInputRef.current?.click()}
                    className="h-9 px-3.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    JSON-Backup importieren
                  </button>
                </>
              )}

              {fullState && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      downloadTextFile(
                        `sparkueche-vorrat-${new Date().toISOString().slice(0, 10)}.csv`,
                        buildInventoryCsv(fullState.inventory),
                        'text/csv;charset=utf-8'
                      );
                      setDataMsg({ ok: true, text: `${fullState.inventory.length} Vorratsartikel als CSV exportiert.` });
                    }}
                    className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Vorrat (.csv)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadTextFile(
                        `sparkueche-ausgaben-alle.csv`,
                        buildExpensesCsv(fullState.expenses),
                        'text/csv;charset=utf-8'
                      );
                      setDataMsg({ ok: true, text: `${fullState.expenses.length} Ausgaben als CSV exportiert.` });
                    }}
                    className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Alle Ausgaben (.csv)
                  </button>
                </>
              )}
            </div>

            {lastBackupMeta && (
              <div className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5 text-[11px] text-[#CFC1CB] flex flex-wrap items-center justify-between gap-2 tabular-nums">
                <span>
                  Letztes geprüftes Backup: <strong className="text-[#F5EFF3]">{lastBackupMeta.exportedAt.slice(0, 16).replace('T', ' ')} UTC</strong> · {lastBackupMeta.itemCount} Artikel
                </span>
                <code className="text-[#6EC494]">SHA-256: {lastBackupMeta.sha256.slice(0, 18)}…</code>
              </div>
            )}

            <div className="pt-3 border-t border-[#F5EFF3]/10 flex flex-wrap gap-2">
              {onPurgeOldReceipts && (
                <button
                  type="button"
                  onClick={() => {
                    const days = Math.max(30, privacy.autoPurgeReceiptsDays || 90);
                    const removed = onPurgeOldReceipts(days);
                    setDataMsg({
                      ok: true,
                      text:
                        removed > 0
                          ? `${removed} archivierte Kassenbons älter als ${days} Tage entfernt.`
                          : `Keine Kassenbons älter als ${days} Tage gefunden.`,
                    });
                  }}
                  className="h-8 px-3 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] hover:border-[#E4B45C]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  Alte Bons bereinigen (&gt; {Math.max(30, privacy.autoPurgeReceiptsDays || 90)} T.)
                </button>
              )}
              {onResetTasteMemory && (
                <button
                  type="button"
                  onClick={() => {
                    onResetTasteMemory();
                    setDataMsg({ ok: true, text: 'Lernverlauf für Geschmacksvorlieben gelöscht.' });
                  }}
                  className="h-8 px-3 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] hover:border-[#E4B45C]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  Lernverlauf leeren
                </button>
              )}
              {onClearCookedHistory && (
                <button
                  type="button"
                  onClick={() => {
                    onClearCookedHistory();
                    setDataMsg({ ok: true, text: 'Kochhistorie geleert.' });
                  }}
                  className="h-8 px-3 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] hover:border-[#E66A6A]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  Kochhistorie leeren
                </button>
              )}
              {onClearSavingsLog && (
                <button
                  type="button"
                  onClick={() => {
                    onClearSavingsLog();
                    setDataMsg({ ok: true, text: 'Sparbuchungs-Protokoll geleert.' });
                  }}
                  className="h-8 px-3 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] hover:border-[#E66A6A]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  Sparprotokoll leeren
                </button>
              )}
            </div>

            {onResetHistoryKeepInventory && (
              <div className="pt-3 border-t border-[#F5EFF3]/10 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#F5EFF3]">
                    Frischer Start (Vorrat behalten, Rest leeren)
                  </p>
                  <p className="text-[11px] text-[#A896A3] mt-0.5">
                    Löscht Kochhistorie, Wochenplan, Einkaufsliste, Inbox, Bons, Ausgaben, Kalender &amp; Reste — dein
                    gesamter Vorrat, Geräte &amp; Einstellungen bleiben vollständig erhalten.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await onResetHistoryKeepInventory({ clearOffers: false });
                    setDataMsg({
                      ok: true,
                      text: 'Alle Verläufe, Pläne, Bons & Einkaufsliste geleert — dein Vorrat blieb vollständig erhalten.',
                    });
                  }}
                  className="h-9 px-3.5 rounded-lg border border-[#C94B82]/55 bg-[#6D214F]/50 hover:bg-[#6D214F] text-xs font-semibold text-[#FAF5F8] shrink-0"
                >
                  Verläufe &amp; Pläne leeren (Vorrat behalten)
                </button>
              </div>
            )}
          </section>

          {serverMode && currentUser && (
            <section className="rounded-xl bg-[#1D1620] border border-[#E66A6A]/30 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                    <Trash2 className="w-4 h-4 text-[#E66A6A]" />
                    Konto &amp; Serverdaten unwiderruflich löschen
                  </h2>
                  <p className="text-xs text-[#A896A3] mt-0.5">
                    Entfernt dein Benutzerkonto, Sitzungen, Vorrat, Pläne und alle hochgeladenen Produktfotos dauerhaft vom Server.
                  </p>
                </div>
                {!deleteConfirmOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteConfirmOpen(true);
                      setDeleteAccountMsg(null);
                    }}
                    className="h-9 px-3.5 rounded-lg border border-[#E66A6A]/45 hover:bg-[#E66A6A]/15 text-xs font-semibold text-[#F5B5B5] shrink-0 cursor-pointer"
                  >
                    Konto löschen …
                  </button>
                )}
              </div>

              {deleteConfirmOpen && (
                <form onSubmit={handleDeleteServerAccount} className="rounded-lg bg-[#161119] border border-[#E66A6A]/35 p-4 space-y-3">
                  <p className="text-xs text-[#F5B5B5]">
                    Diese Aktion kann nicht rückgängig gemacht werden. Bitte bestätige die Löschung von @{currentUser.username} mit deinem Passwort:
                  </p>
                  {deleteAccountMsg && (
                    <p role="alert" className="text-xs text-[#E66A6A]">
                      {deleteAccountMsg.text}
                    </p>
                  )}
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex-1 min-w-[200px]">
                      <label htmlFor="delete-account-pw" className="block text-xs text-[#CFC1CB] mb-1">
                        Aktuelles Passwort
                      </label>
                      <input
                        id="delete-account-pw"
                        type="password"
                        required
                        autoComplete="current-password"
                        value={deleteAccountPw}
                        onChange={(e) => setDeleteAccountPw(e.target.value)}
                        className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={deleteAccountBusy}
                      className="h-9 px-3.5 rounded-lg bg-[#E66A6A] hover:bg-[#dc5757] disabled:opacity-60 text-xs font-semibold text-[#120F14] cursor-pointer"
                    >
                      {deleteAccountBusy ? 'Lösche …' : 'Endgültig löschen'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteConfirmOpen(false);
                        setDeleteAccountPw('');
                        setDeleteAccountMsg(null);
                      }}
                      className="h-9 px-3 rounded-lg border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      Abbrechen
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
        </div>
      )}

      {/* SUB-TAB 6: System & Konto (Teil 2 - Geräte-Sync, PWA & Ollama) */}
      {activeSubTab === 'system' && (
        <div className="space-y-6">
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#DE6B9C]" />
                Geräte-Sync &amp; App-Installation (PWA)
              </h2>
              <p className="text-xs text-[#A896A3] mt-0.5">
                {syncConnected
                  ? `Echtzeit-Sync aktiv (${linkedDeviceCount || 1} verknüpftes Gerät/e) — Tabs & Einkaufsliste nahtlos weiterführen.`
                  : 'Verbinde PC, Smartphone & Tablet in Echtzeit oder installiere SparKüche als offline-fähige App.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PWAInstallButton showGuideFallback />
              {onOpenLinkedDevices && (
                <button
                  type="button"
                  onClick={onOpenLinkedDevices}
                  className="h-10 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#822960] text-xs font-semibold text-[#FAF5F8] inline-flex items-center gap-2"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Verknüpfte Geräte verwalten
                </button>
              )}
            </div>
          </section>

          {!serverMode && (
            <section className="rounded-xl bg-[#1D1620] border border-[#E4B45C]/25 p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-2xl">
                  <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#E4B45C]" />
                    Budget-Testkonto (€0 Spar-Simulation)
                  </h2>
                  <p className="text-xs text-[#A896A3] mt-1">
                    {budgetTestMode
                      ? 'Das isolierte Testkonto ist gerade aktiv. Alle Änderungen bleiben vom echten Konto getrennt — deine vorherigen lokalen Daten sind sicher gespeichert.'
                      : 'Teste Vorrats-Rettung, Undo/Redo, Kassenbon-Inbox, Discounter-Angebote, 160-€-Monatsbudget und abwechslungsreiche Spar-Wochenpläne mit realistischen Beispieldaten — ohne echtes Geld auszugeben.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {budgetTestMode ? (
                    <>
                      {onResetBudgetTestMode && (
                        <button
                          type="button"
                          onClick={onResetBudgetTestMode}
                          className="h-9 px-3 rounded-lg border border-[#F5EFF3]/15 hover:border-[#E4B45C]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Testkonto zurücksetzen
                        </button>
                      )}
                      {onExitBudgetTestMode && (
                        <button
                          type="button"
                          onClick={onExitBudgetTestMode}
                          className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#822960] text-xs font-semibold text-[#FAF5F8] cursor-pointer"
                        >
                          Zurück zum echten Konto
                        </button>
                      )}
                    </>
                  ) : (
                    onEnterBudgetTestMode && (
                      <button
                        type="button"
                        onClick={onEnterBudgetTestMode}
                        className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#822960] text-xs font-semibold text-[#FAF5F8] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Testkonto starten
                      </button>
                    )
                  )}
                </div>
              </div>
              {budgetTestMode && (
                <p className="text-[11px] text-[#E4B45C]/90">
                  Enthält 44 Vorräte (4 kritisch, mehrere angebrochen &amp; 6 einzelne Eier), 2 Test-Kassenbons in der Inbox, 12 Wochenangebote, 160-€-Budget mit Vergleichsmonaten, 23,90 € Monatsersparnis &amp; 7-Tage-Sparplan. Beim Zurücksetzen werden nur die Testdaten neu erstellt — dein echtes Konto bleibt unverändert.
                </p>
              )}
            </section>
          )}

          {!serverMode && (
            <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3]">Beispieldaten zurücksetzen</h2>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  Stellt die lokalen Demo-Daten dieses Browsers auf den Ausgangszustand zurück.
                </p>
              </div>
              <button
                type="button"
                onClick={onResetDemoData}
                className="h-9 px-3 rounded-lg border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-xs text-[#A896A3] hover:text-[#F5EFF3]"
              >
                Lokale Beispieldaten zurücksetzen
              </button>
            </section>
          )}

        {/* Browser Push Expiry & Thaw Notifications */}
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
          {(() => {
            const notifCfg = preferences.expiryNotifications ?? DEFAULT_EXPIRY_NOTIFICATIONS;
            const updateNotif = (patch: Partial<typeof notifCfg>) =>
              onUpdatePreferences({ expiryNotifications: { ...notifCfg, ...patch } });
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                      <Bell className="w-4 h-4 text-[#DE6B9C]" />
                      Ablauf- &amp; Auftau-Benachrichtigungen (Browser-Push)
                    </h2>
                    <p className="text-xs text-[#A896A3] mt-0.5">
                      Erinnert einmal täglich direkt im Browser oder auf dem Handy an ablaufende Vorräte und Auftau-Komponenten.
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={notifCfg.enabled}
                    onClick={async () => {
                      if (!notifCfg.enabled && getNotificationPermission() === 'default') {
                        const perm = await requestNotificationPermission();
                        setNotifPerm(perm);
                        if (perm !== 'granted') {
                          setNotifStatusMsg('Browser-Berechtigung wurde noch nicht erteilt.');
                          return;
                        }
                      }
                      updateNotif({ enabled: !notifCfg.enabled });
                      setNotifStatusMsg('');
                    }}
                    className={`h-9 px-3.5 rounded-lg border text-xs font-semibold ${
                      notifCfg.enabled
                        ? 'bg-[#6EC494]/18 border-[#6EC494]/50 text-[#6EC494]'
                        : 'bg-[#241B28] border-[#F5EFF3]/15 text-[#F5EFF3]'
                    }`}
                  >
                    {notifCfg.enabled ? 'Aktiviert' : 'Aktivieren'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <label className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.08] p-3 flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-[#F5EFF3]">Kritisch (1–2 Tage)</span>
                    <input
                      type="checkbox"
                      checked={notifCfg.notifyCritical}
                      onChange={(e) => updateNotif({ notifyCritical: e.target.checked })}
                      className="accent-[#C94B82]"
                    />
                  </label>
                  <label className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.08] p-3 flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-[#F5EFF3]">Bald fällig (diese Woche)</span>
                    <input
                      type="checkbox"
                      checked={notifCfg.notifySoon}
                      onChange={(e) => updateNotif({ notifySoon: e.target.checked })}
                      className="accent-[#C94B82]"
                    />
                  </label>
                  <label className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.08] p-3 flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-[#F5EFF3]">Auftau-Hinweise (Vortag)</span>
                    <input
                      type="checkbox"
                      checked={notifCfg.notifyThaw}
                      onChange={(e) => updateNotif({ notifyThaw: e.target.checked })}
                      className="accent-[#C94B82]"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#A896A3]">
                    Browser-Status:{' '}
                    <strong className="text-[#CFC1CB]">
                      {notifPerm === 'granted'
                        ? 'Freigegeben'
                        : notifPerm === 'denied'
                          ? 'Blockiert'
                          : notifPerm === 'unsupported'
                            ? 'Nicht unterstützt'
                            : 'Noch nicht gefragt'}
                    </strong>
                    {notifStatusMsg ? ` · ${notifStatusMsg}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const perm = await requestNotificationPermission();
                      setNotifPerm(perm);
                      if (perm === 'granted') {
                        sendBrowserNotification(
                          'SparKüche Test-Erinnerung',
                          'Ablauf- und Auftau-Hinweise funktionieren auf diesem Gerät.',
                          `test-${Date.now()}`
                        );
                        setNotifStatusMsg('Test-Benachrichtigung gesendet.');
                      } else {
                        setNotifStatusMsg('Bitte Mitteilungen im Browser zulassen.');
                      }
                    }}
                    className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3]"
                  >
                    Test-Benachrichtigung senden
                  </button>
                </div>
              </>
            );
          })()}
        </section>

        {/* WireGuard & Tailscale Remote Access Assistant */}
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
          {(() => {
            const host = typeof window !== 'undefined' && window.location.hostname ? window.location.hostname : 'sparkueche.local';
            const snippet =
              vpnMode === 'tailscale'
                ? `# Auf dem SparKüche-Heimserver (ohne Router-Portfreigabe):\ncurl -fsSL https://tailscale.com/install.sh | sh\nsudo tailscale up --ssh\n\n# Danach auf dem Handy in der Tailscale-App anmelden und öffnen:\nhttps://${host === 'localhost' ? 'sparkueche' : host}:3000/?view=mobile`
                : `[Interface]\nPrivateKey = <CLIENT_PRIVATE_KEY>\nAddress = 10.66.66.2/32\nDNS = 192.168.178.1\n\n[Peer]\nPublicKey = <SERVER_PUBLIC_KEY>\nAllowedIPs = 192.168.178.0/24\nEndpoint = <DYNDNS_OR_IP>:51820\nPersistentKeepalive = 25`;
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                      <Shield className="w-4 h-4 text-[#6EC494]" />
                      Sicherer Fernzugriff für unterwegs (WireGuard &amp; Tailscale)
                    </h2>
                    <p className="text-xs text-[#A896A3] mt-0.5">
                      Greife im Supermarkt direkt auf Einkaufsliste &amp; Vorrat zu — ohne offene Router-Ports im Internet.
                    </p>
                  </div>
                  <div className="inline-flex rounded-lg bg-[#120F14] p-1 border border-[#F5EFF3]/10">
                    {(
                      [
                        ['tailscale', 'Tailscale (einfach)'],
                        ['wireguard', 'WireGuard (.conf)'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setVpnMode(k)}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-medium ${
                          vpnMode === k ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative rounded-lg bg-[#120F14] border border-[#F5EFF3]/10 p-3">
                  <pre className="text-[11px] leading-relaxed text-[#CFC1CB] overflow-x-auto pr-20">{snippet}</pre>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(snippet).then(() => {
                        setVpnCopied(true);
                        window.setTimeout(() => setVpnCopied(false), 1800);
                      });
                    }}
                    className="absolute top-2.5 right-2.5 h-8 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] font-medium text-[#F5EFF3] inline-flex items-center gap-1"
                  >
                    {vpnCopied ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                    {vpnCopied ? 'Kopiert' : 'Kopieren'}
                  </button>
                </div>

                <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-[#A896A3]">
                  <li className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.06] p-2.5">
                    <strong className="text-[#F5EFF3] block mb-0.5">1. Heimserver verbinden</strong>
                    Tailscale oder WireGuard auf dem Host aktivieren (100 % verschlüsselter Tunnel).
                  </li>
                  <li className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.06] p-2.5">
                    <strong className="text-[#F5EFF3] block mb-0.5">2. Handy koppeln</strong>
                    App am Smartphone starten — keine Firewall- oder Port-Freigabe am Router nötig.
                  </li>
                  <li className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.06] p-2.5">
                    <strong className="text-[#F5EFF3] block mb-0.5">3. PWA unterwegs nutzen</strong>
                    Installierte SparKüche-App öffnet direkt Vorrat, Barcode &amp; Live-Einkaufsliste.
                  </li>
                </ol>
              </>
            );
          })()}
        </section>
        </div>
      )}
    </div>
  );
});
