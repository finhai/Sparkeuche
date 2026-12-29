import { type User } from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { detectStandalonePwa } from './pwa';
import type { AppState, TabKey, ViewMode } from './types';

const DEVICE_ID_STORAGE_KEY = 'sparkueche_device_id_v1';
const DEVICE_NAME_STORAGE_KEY = 'sparkueche_device_name_v1';
const PAIRING_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface LocalDeviceMeta {
  deviceId: string;
  name: string;
  platform: 'desktop' | 'mobile' | 'tablet';
  isStandalonePwa: boolean;
}

export interface LinkedDeviceRecord {
  deviceId: string;
  ownerUid: string;
  name: string;
  platform: 'desktop' | 'mobile' | 'tablet';
  isStandalonePwa: boolean;
  activeTab: TabKey;
  activeView: ViewMode;
  statusLabel: string;
  lastSeenMs: number;
  commandTab?: string;
  commandView?: '' | ViewMode;
  commandNonce?: number;
  commandFrom?: string;
}

export interface HouseholdSyncState {
  groupId: string;
  groupName: string;
  ownerUid: string;
  memberUids: string[];
  version: number;
  updatedByDeviceId: string;
  updatedByName: string;
  updatedAtMs: number;
  state: Partial<AppState>;
}

export interface PairingCodeResult {
  code: string;
  groupId: string;
  groupName: string;
  expiresAtMs: number;
}

export interface EnsureHouseholdResult {
  groupId: string;
  groupName: string;
  ownerUid: string;
  memberUids: string[];
  version: number;
  updatedByDeviceId: string;
  updatedByName: string;
  state: Partial<AppState> | null;
  createdNew: boolean;
}

export function formatFirebaseSyncError(err: unknown, fallback = 'Synchronisation fehlgeschlagen.'): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  let inner = raw;
  let path = '';
  let opType = '';
  if (raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string; operationType?: string };
      if (parsed.error) inner = parsed.error;
      if (parsed.path) path = parsed.path;
      if (parsed.operationType) opType = parsed.operationType;
    } catch {
      // Keep raw string
    }
  }
  const low = inner.toLowerCase();
  if (low.includes('auth/popup-blocked') || low.includes('popup_blocked')) {
    return 'Anmelde-Popup wurde vom Browser blockiert. Weiterleitung wird genutzt …';
  }
  if (low.includes('auth/popup-closed-by-user')) {
    return 'Google-Anmeldefenster wurde geschlossen, bevor die Anmeldung abgeschlossen war.';
  }
  if (low.includes('auth/unauthorized-domain')) {
    return 'Diese Domain ist in Firebase Auth noch nicht als autorisierte Domain freigegeben.';
  }
  if (low.includes('auth/operation-not-supported')) {
    return 'Popup-Anmeldung wird hier nicht unterstützt — bitte erneut tippen für Weiterleitung.';
  }
  if (low.includes('auth/network-request-failed') || low.includes('client is offline') || low.includes('unavailable')) {
    return 'Keine Verbindung zur Cloud — Änderungen bleiben lokal gespeichert und werden bei Verbindung nachgesendet.';
  }
  if (low.includes('permission-denied') || low.includes('missing or insufficient permissions')) {
    if (path.includes('pairingCodes')) {
      return 'Kopplungscode ist abgelaufen, ungültig oder gehört zu einer anderen Gruppe.';
    }
    if ((path.includes('syncGroups') && opType === 'create') || path.includes('userProfiles')) {
      return 'Zugang nur auf Einladung: Bitte öffne zuerst einen gültigen Einladungs- / Kopplungslink (?pair=...) vom Haushalts-Admin.';
    }
    return 'Cloud-Berechtigung abgewiesen. Bitte kurz trennen und mit gültiger Einladung erneut anmelden.';
  }
  return inner || fallback;
}

function detectPlatform(): 'desktop' | 'mobile' | 'tablet' {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent.toLowerCase();
  if (/ipad|tablet/.test(ua) || (/android/.test(ua) && !/mobile/.test(ua))) {
    return 'tablet';
  }
  if (/iphone|ipod|android.*mobile|mobi/.test(ua)) {
    return 'mobile';
  }
  return 'desktop';
}

function defaultDeviceName(platform: 'desktop' | 'mobile' | 'tablet', standalone: boolean): string {
  if (typeof navigator === 'undefined') return 'SparKüche Gerät';
  const ua = navigator.userAgent.toLowerCase();
  const suffix = standalone ? ' · App' : '';
  if (/iphone/.test(ua)) return `iPhone${suffix}`;
  if (/ipad/.test(ua)) return `iPad${suffix}`;
  if (/android/.test(ua)) return platform === 'tablet' ? `Android-Tablet${suffix}` : `Android-Handy${suffix}`;
  if (/macintosh|mac os/.test(ua)) return `Mac${suffix}`;
  if (/windows/.test(ua)) return `Windows-PC${suffix}`;
  if (/linux/.test(ua)) return `Linux-PC${suffix}`;
  return platform === 'mobile' ? `Smartphone${suffix}` : platform === 'tablet' ? `Tablet${suffix}` : `Desktop${suffix}`;
}

export function getOrCreateLocalDevice(): LocalDeviceMeta {
  const platform = detectPlatform();
  const isStandalonePwa = detectStandalonePwa();
  let deviceId = '';
  let name = '';
  try {
    deviceId = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY) || '';
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(deviceId)) {
      const randBytes = new Uint8Array(8);
      crypto.getRandomValues(randBytes);
      const rand = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
      deviceId = `dev_${rand}`.slice(0, 40);
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
    }
    name = (window.localStorage.getItem(DEVICE_NAME_STORAGE_KEY) || '').trim();
    if (!name) {
      name = defaultDeviceName(platform, isStandalonePwa);
      window.localStorage.setItem(DEVICE_NAME_STORAGE_KEY, name);
    }
  } catch {
    deviceId = 'dev_browser_fallback';
    name = defaultDeviceName(platform, isStandalonePwa);
  }
  return {
    deviceId,
    name: name.slice(0, 60),
    platform,
    isStandalonePwa,
  };
}

export function saveLocalDeviceName(nextName: string): string {
  const cleaned = nextName.trim().slice(0, 60) || 'Mein Gerät';
  try {
    window.localStorage.setItem(DEVICE_NAME_STORAGE_KEY, cleaned);
  } catch {
    // Ignore storage error
  }
  return cleaned;
}

function stripLargeImagesAndUndefined(value: unknown, depth = 0): unknown {
  if (depth > 14 || value === undefined || typeof value === 'function' || typeof value === 'symbol') {
    return undefined;
  }
  if (value === null) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    if (value.startsWith('data:image/') && value.length > 2048) {
      return '';
    }
    return value;
  }
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      const sanitized = stripLargeImagesAndUndefined(item, depth + 1);
      if (sanitized !== undefined) out.push(sanitized);
    }
    return out;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'customImageDataUrl' && typeof v === 'string' && v.startsWith('data:image/') && v.length > 2048) {
        continue;
      }
      const sanitized = stripLargeImagesAndUndefined(v, depth + 1);
      if (sanitized !== undefined) {
        out[k] = sanitized;
      }
    }
    return out;
  }
  return undefined;
}

function selectBalancedOffersForSync(offers: AppState['offers'], maxCount = 900): AppState['offers'] {
  if (!Array.isArray(offers) || offers.length <= maxCount) {
    return Array.isArray(offers) ? offers : [];
  }
  const buckets = new Map<string, AppState['offers']>();
  for (const offer of offers) {
    const key = (offer.store || 'Sonstige').trim().toLowerCase();
    const list = buckets.get(key) ?? [];
    list.push(offer);
    buckets.set(key, list);
  }
  const queues = Array.from(buckets.values());
  const selected: AppState['offers'] = [];
  let round = 0;
  while (selected.length < maxCount) {
    let added = false;
    for (const q of queues) {
      if (round < q.length) {
        selected.push(q[round]);
        added = true;
        if (selected.length >= maxCount) break;
      }
    }
    if (!added) break;
    round += 1;
  }
  return selected;
}

export function sanitizeStateForFirestore(state: AppState): Record<string, unknown> {
  let offerBudget = 900;
  let result: Record<string, unknown> = {};
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const syncable: Partial<AppState> = {
      inventoryView: state.inventoryView,
      inventory: state.inventory.slice(0, 400),
      inbox: state.inbox.slice(0, 40).map((e) => ({ ...e, previewDataUrl: '' })),
      offers: selectBalancedOffersForSync(state.offers, offerBudget),
      mealPlan: state.mealPlan,
      plannedRecipes: state.plannedRecipes.slice(0, 80),
      shoppingList: state.shoppingList.slice(0, 250),
      expenses: state.expenses.slice(0, 400),
      budgetLimits: state.budgetLimits,
      receipts: state.receipts.slice(0, 100),
      excludedRules: state.excludedRules.slice(0, 120),
      preferences: state.preferences,
      equipment: state.equipment,
      tasteMemory: state.tasteMemory,
      preferenceSuggestions: (state.preferenceSuggestions ?? []).slice(0, 40),
      calendarDays: state.calendarDays.slice(0, 120),
      cookedComponents: state.cookedComponents.slice(0, 80),
      appliances: state.appliances.slice(0, 40),
      customStores: (state.customStores ?? []).slice(0, 40),
      savingsLog: (state.savingsLog ?? []).slice(0, 300),
      stapleRules: (state.stapleRules ?? []).slice(0, 80),
      historyResetVersion: state.historyResetVersion,
    };
    result = (stripLargeImagesAndUndefined(syncable) as Record<string, unknown>) || {};
    if (JSON.stringify(result).length <= 750_000 || offerBudget <= 200) {
      break;
    }
    offerBudget = Math.floor(offerBudget * 0.65);
  }
  return result;
}

function timestampToMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function parseGroupSnapshot(
  groupId: string,
  data: Record<string, unknown>,
  createdNew = false
): EnsureHouseholdResult {
  return {
    groupId,
    groupName: typeof data.name === 'string' && data.name.trim() ? data.name : 'Mein Haushalt',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    memberUids: Array.isArray(data.memberUids) ? (data.memberUids as string[]) : [],
    version: typeof data.version === 'number' && data.version >= 1 ? data.version : 1,
    updatedByDeviceId: typeof data.updatedByDeviceId === 'string' ? data.updatedByDeviceId : '',
    updatedByName: typeof data.updatedByName === 'string' ? data.updatedByName : 'Anderes Gerät',
    state: (data.state && typeof data.state === 'object' ? data.state : null) as Partial<AppState> | null,
    createdNew,
  };
}

export async function fetchHouseholdVersion(groupId: string): Promise<number | null> {
  try {
    const snap = await getDoc(doc(db, 'syncGroups', groupId));
    if (!snap.exists()) return null;
    const v = snap.data().version;
    return typeof v === 'number' && v >= 1 ? v : 1;
  } catch {
    return null;
  }
}

export async function ensureHouseholdForUser(
  user: User,
  currentState: AppState,
  deviceMeta: LocalDeviceMeta
): Promise<EnsureHouseholdResult> {
  const profilePath = `userProfiles/${user.uid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Haushalt').slice(0, 60);
  let existingGroupId = '';
  try {
    const profileSnap = await getDoc(doc(db, 'userProfiles', user.uid));
    if (profileSnap.exists()) {
      const data = profileSnap.data() as { activeGroupId?: string };
      if (data.activeGroupId) {
        existingGroupId = data.activeGroupId;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, profilePath);
  }

  if (existingGroupId) {
    try {
      const groupSnap = await getDoc(doc(db, 'syncGroups', existingGroupId));
      if (groupSnap.exists()) {
        const d = groupSnap.data();
        const members = Array.isArray(d.memberUids) ? (d.memberUids as string[]) : [];
        if (members.includes(user.uid) || d.ownerUid === user.uid) {
          return parseGroupSnapshot(existingGroupId, d, false);
        }
      }
    } catch {
      // Group may have been deleted/left; fall back to personal household cleanly below
    }
  }

  const cleanUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'user';
  const groupId = `hh_${cleanUid}`;

  // Check if personal household already exists before calling setDoc(version: 1)
  try {
    const personalSnap = await getDoc(doc(db, 'syncGroups', groupId));
    if (personalSnap.exists()) {
      const d = personalSnap.data();
      try {
        await setDoc(doc(db, 'userProfiles', user.uid), {
          uid: user.uid,
          activeGroupId: groupId,
          displayName: displayName.slice(0, 80),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, profilePath);
      }
      return parseGroupSnapshot(groupId, d, false);
    }
  } catch {
    // Document may not exist yet or unreadable until created below
  }

  const sanitized = sanitizeStateForFirestore(currentState);
  try {
    await setDoc(doc(db, 'syncGroups', groupId), {
      ownerUid: user.uid,
      name: `${displayName} Haushalt`.slice(0, 80),
      memberUids: [user.uid],
      state: sanitized,
      version: 1,
      updatedAt: serverTimestamp(),
      updatedByDeviceId: deviceMeta.deviceId,
      updatedByName: deviceMeta.name.slice(0, 64) || 'Gerät',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `syncGroups/${groupId}`);
  }

  try {
    await setDoc(doc(db, 'userProfiles', user.uid), {
      uid: user.uid,
      activeGroupId: groupId,
      displayName: displayName.slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }

  return {
    groupId,
    groupName: `${displayName} Haushalt`.slice(0, 80),
    ownerUid: user.uid,
    memberUids: [user.uid],
    version: 1,
    updatedByDeviceId: deviceMeta.deviceId,
    updatedByName: deviceMeta.name.slice(0, 64) || 'Gerät',
    state: null,
    createdNew: true,
  };
}

export function subscribeHouseholdState(
  groupId: string,
  onChange: (syncState: HouseholdSyncState) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `syncGroups/${groupId}`;
  return onSnapshot(
    doc(db, 'syncGroups', groupId),
    (snapshot) => {
      if (!snapshot.exists()) return;
      const d = snapshot.data();
      onChange({
        groupId: snapshot.id,
        groupName: typeof d.name === 'string' ? d.name : 'Mein Haushalt',
        ownerUid: typeof d.ownerUid === 'string' ? d.ownerUid : '',
        memberUids: Array.isArray(d.memberUids) ? d.memberUids : [],
        version: typeof d.version === 'number' ? d.version : 1,
        updatedByDeviceId: typeof d.updatedByDeviceId === 'string' ? d.updatedByDeviceId : '',
        updatedByName: typeof d.updatedByName === 'string' ? d.updatedByName : 'Anderes Gerät',
        updatedAtMs: timestampToMs(d.updatedAt),
        state: (d.state && typeof d.state === 'object' ? d.state : {}) as Partial<AppState>,
      });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeLinkedDevices(
  groupId: string,
  onChange: (devices: LinkedDeviceRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `syncGroups/${groupId}/devices`;
  const q = query(collection(db, 'syncGroups', groupId, 'devices'), limit(20));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: LinkedDeviceRecord[] = snapshot.docs.map((d) => {
        const raw = d.data();
        return {
          deviceId: d.id,
          ownerUid: typeof raw.ownerUid === 'string' ? raw.ownerUid : '',
          name: typeof raw.name === 'string' ? raw.name : 'Gerät',
          platform:
            raw.platform === 'mobile' || raw.platform === 'tablet' || raw.platform === 'desktop'
              ? raw.platform
              : 'desktop',
          isStandalonePwa: Boolean(raw.isStandalonePwa),
          activeTab: (typeof raw.activeTab === 'string' ? raw.activeTab : 'home') as TabKey,
          activeView: raw.activeView === 'mobile' ? 'mobile' : 'desktop',
          statusLabel: typeof raw.statusLabel === 'string' ? raw.statusLabel : '',
          lastSeenMs: timestampToMs(raw.lastSeenAt),
          commandTab: typeof raw.commandTab === 'string' ? raw.commandTab : '',
          commandView: raw.commandView === 'mobile' || raw.commandView === 'desktop' ? raw.commandView : '',
          commandNonce: typeof raw.commandNonce === 'number' ? raw.commandNonce : 0,
          commandFrom: typeof raw.commandFrom === 'string' ? raw.commandFrom : '',
        };
      });
      list.sort((a, b) => b.lastSeenMs - a.lastSeenMs);
      onChange(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function pushStateToGroup(
  groupId: string,
  state: AppState,
  nextVersion: number,
  deviceMeta: LocalDeviceMeta,
  groupName?: string
): Promise<void> {
  const path = `syncGroups/${groupId}`;
  const payload: Record<string, unknown> = {
    state: sanitizeStateForFirestore(state),
    version: Math.max(1, Math.round(nextVersion)),
    updatedAt: serverTimestamp(),
    updatedByDeviceId: deviceMeta.deviceId,
    updatedByName: deviceMeta.name.slice(0, 64),
  };
  if (groupName && groupName.trim()) {
    payload.name = groupName.trim().slice(0, 80);
  }
  try {
    await updateDoc(doc(db, 'syncGroups', groupId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function upsertDevicePresence(
  groupId: string,
  userUid: string,
  deviceMeta: LocalDeviceMeta,
  activeTab: TabKey,
  activeView: ViewMode,
  statusLabel: string,
  clearCommand = false
): Promise<void> {
  const path = `syncGroups/${groupId}/devices/${deviceMeta.deviceId}`;
  const ref = doc(db, 'syncGroups', groupId, 'devices', deviceMeta.deviceId);
  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        deviceId: deviceMeta.deviceId,
        ownerUid: userUid,
        name: deviceMeta.name.slice(0, 60),
        platform: deviceMeta.platform,
        isStandalonePwa: deviceMeta.isStandalonePwa,
        activeTab,
        activeView,
        statusLabel: statusLabel.slice(0, 80),
        lastSeenAt: serverTimestamp(),
      });
    } else {
      const updatePayload: Record<string, unknown> = {
        name: deviceMeta.name.slice(0, 60),
        platform: deviceMeta.platform,
        isStandalonePwa: deviceMeta.isStandalonePwa,
        activeTab,
        activeView,
        statusLabel: statusLabel.slice(0, 80),
        lastSeenAt: serverTimestamp(),
      };
      if (clearCommand) {
        updatePayload.commandTab = '';
        updatePayload.commandView = '';
      }
      await updateDoc(ref, updatePayload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function sendDeviceHandoff(
  groupId: string,
  targetDeviceId: string,
  commandTab: TabKey,
  commandView: ViewMode,
  fromDeviceName: string
): Promise<void> {
  const path = `syncGroups/${groupId}/devices/${targetDeviceId}`;
  try {
    await updateDoc(doc(db, 'syncGroups', groupId, 'devices', targetDeviceId), {
      commandTab,
      commandView,
      commandNonce: Math.floor(Date.now()),
      commandFrom: fromDeviceName.slice(0, 60),
      lastSeenAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeLinkedDevice(groupId: string, deviceId: string): Promise<void> {
  const path = `syncGroups/${groupId}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'syncGroups', groupId, 'devices', deviceId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function generatePairingCode(
  groupId: string,
  groupName: string,
  createdByName: string
): Promise<PairingCodeResult> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Bitte melde dich zuerst mit Google an.');
  }
  const codeBytes = new Uint8Array(8);
  crypto.getRandomValues(codeBytes);
  let code = '';
  for (let i = 0; i < codeBytes.length; i++) {
    code += PAIRING_CHARS[codeBytes[i] % PAIRING_CHARS.length];
  }
  const expiresAtMs = Date.now() + 15 * 60 * 1000;
  const path = `pairingCodes/${code}`;
  try {
    await setDoc(doc(db, 'pairingCodes', code), {
      code,
      groupId,
      groupName: groupName.slice(0, 80) || 'Mein Haushalt',
      ownerUid: uid,
      createdByName: createdByName.slice(0, 60) || 'SparKüche',
      createdAt: serverTimestamp(),
      expiresAtMs,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  return { code, groupId, groupName, expiresAtMs };
}

export async function joinHouseholdByPairingCode(
  rawCode: string,
  user: User
): Promise<EnsureHouseholdResult> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (code.length < 6 || code.length > 12) {
    throw new Error('Bitte einen gültigen 6-stelligen Kopplungscode eingeben.');
  }
  const codePath = `pairingCodes/${code}`;
  let codeData: { groupId?: string; groupName?: string; expiresAtMs?: number } | null = null;
  try {
    const snap = await getDoc(doc(db, 'pairingCodes', code));
    if (!snap.exists()) {
      throw new Error('Kopplungscode wurde nicht gefunden.');
    }
    codeData = snap.data() as { groupId?: string; groupName?: string; expiresAtMs?: number };
  } catch (err) {
    if (err instanceof Error && err.message.includes('Kopplungscode')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, codePath);
  }

  if (!codeData?.groupId || !codeData.expiresAtMs || codeData.expiresAtMs <= Date.now()) {
    throw new Error('Dieser Kopplungscode ist abgelaufen. Bitte auf dem ersten Gerät neu erzeugen.');
  }

  const groupPath = `syncGroups/${codeData.groupId}`;
  try {
    await updateDoc(doc(db, 'syncGroups', codeData.groupId), {
      memberUids: arrayUnion(user.uid),
      joiningCode: code,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, groupPath);
  }

  const profilePath = `userProfiles/${user.uid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Mitglied').slice(0, 80);
  try {
    await setDoc(doc(db, 'userProfiles', user.uid), {
      uid: user.uid,
      activeGroupId: codeData.groupId,
      displayName,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }

  try {
    const joinedSnap = await getDoc(doc(db, 'syncGroups', codeData.groupId));
    if (joinedSnap.exists()) {
      return parseGroupSnapshot(codeData.groupId, joinedSnap.data(), false);
    }
  } catch {
    // Listener will hydrate immediately afterwards
  }

  return {
    groupId: codeData.groupId,
    groupName: codeData.groupName || 'Haushalt',
    ownerUid: '',
    memberUids: [user.uid],
    version: 1,
    updatedByDeviceId: '',
    updatedByName: 'Haushalt',
    state: null,
    createdNew: false,
  };
}

export async function leaveHouseholdGroup(
  groupId: string,
  user: User,
  currentState: AppState,
  deviceMeta: LocalDeviceMeta
): Promise<EnsureHouseholdResult | null> {
  try {
    await deleteDoc(doc(db, 'syncGroups', groupId, 'devices', deviceMeta.deviceId)).catch(() => {});
    await updateDoc(doc(db, 'syncGroups', groupId), {
      memberUids: arrayRemove(user.uid),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Even if user is owner or group was cleaned up, reset pointer cleanly
  }
  const cleanUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'user';
  const personalGroupId = `hh_${cleanUid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Haushalt').slice(0, 60);
  let nextVersion = 1;
  try {
    const existingSnap = await getDoc(doc(db, 'syncGroups', personalGroupId)).catch(() => null);
    if (existingSnap && existingSnap.exists()) {
      const existingVer = existingSnap.data().version;
      nextVersion = typeof existingVer === 'number' && existingVer >= 1 ? existingVer + 1 : 2;
      await updateDoc(doc(db, 'syncGroups', personalGroupId), {
        name: `${displayName} Haushalt`.slice(0, 80),
        state: sanitizeStateForFirestore(currentState),
        version: nextVersion,
        updatedAt: serverTimestamp(),
        updatedByDeviceId: deviceMeta.deviceId,
        updatedByName: deviceMeta.name.slice(0, 64) || 'Gerät',
      });
    } else {
      await setDoc(doc(db, 'syncGroups', personalGroupId), {
        ownerUid: user.uid,
        name: `${displayName} Haushalt`.slice(0, 80),
        memberUids: [user.uid],
        state: sanitizeStateForFirestore(currentState),
        version: 1,
        updatedAt: serverTimestamp(),
        updatedByDeviceId: deviceMeta.deviceId,
        updatedByName: deviceMeta.name.slice(0, 64) || 'Gerät',
      });
    }
    await setDoc(doc(db, 'userProfiles', user.uid), {
      uid: user.uid,
      activeGroupId: personalGroupId,
      displayName: displayName.slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch {
    await deleteDoc(doc(db, 'userProfiles', user.uid)).catch(() => {});
    return null;
  }
  return {
    groupId: personalGroupId,
    groupName: `${displayName} Haushalt`.slice(0, 80),
    ownerUid: user.uid,
    memberUids: [user.uid],
    version: nextVersion,
    updatedByDeviceId: deviceMeta.deviceId,
    updatedByName: deviceMeta.name.slice(0, 64) || 'Gerät',
    state: null,
    createdNew: nextVersion === 1,
  };
}
