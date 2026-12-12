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
      const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      deviceId = `dev_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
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

export function sanitizeStateForFirestore(state: AppState): Record<string, unknown> {
  const syncable: Partial<AppState> = {
    inventoryView: state.inventoryView,
    inventory: state.inventory.slice(0, 400),
    inbox: state.inbox.slice(0, 40).map((e) => ({ ...e, previewDataUrl: '' })),
    offers: state.offers.slice(0, 250),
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
  };
  return (stripLargeImagesAndUndefined(syncable) as Record<string, unknown>) || {};
}

function timestampToMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export async function ensureHouseholdForUser(
  user: User,
  currentState: AppState,
  deviceMeta: LocalDeviceMeta
): Promise<string> {
  const profilePath = `userProfiles/${user.uid}`;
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
        return existingGroupId;
      }
    } catch {
      // Group may have been deleted/left; recreate cleanly below
    }
  }

  const cleanUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'user';
  const groupId = `hh_${cleanUid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Haushalt').slice(0, 60);

  try {
    await setDoc(doc(db, 'syncGroups', groupId), {
      ownerUid: user.uid,
      name: `${displayName} Haushalt`.slice(0, 80),
      memberUids: [user.uid],
      state: sanitizeStateForFirestore(currentState),
      version: 1,
      updatedAt: serverTimestamp(),
      updatedByDeviceId: deviceMeta.deviceId,
      updatedByName: deviceMeta.name,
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

  return groupId;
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
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += PAIRING_CHARS[Math.floor(Math.random() * PAIRING_CHARS.length)];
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
): Promise<{ groupId: string; groupName: string }> {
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

  return {
    groupId: codeData.groupId,
    groupName: codeData.groupName || 'Haushalt',
  };
}

export async function leaveHouseholdGroup(
  groupId: string,
  user: User,
  currentState: AppState,
  deviceMeta: LocalDeviceMeta
): Promise<string> {
  try {
    await deleteDoc(doc(db, 'syncGroups', groupId, 'devices', deviceMeta.deviceId)).catch(() => {});
    await updateDoc(doc(db, 'syncGroups', groupId), {
      memberUids: arrayRemove(user.uid),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Even if user is owner or group was cleaned up, reset pointer to personal group
  }
  const cleanUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'user';
  const personalGroupId = `hh_${cleanUid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Haushalt').slice(0, 60);
  try {
    await setDoc(doc(db, 'syncGroups', personalGroupId), {
      ownerUid: user.uid,
      name: `${displayName} Haushalt`.slice(0, 80),
      memberUids: [user.uid],
      state: sanitizeStateForFirestore(currentState),
      version: 1,
      updatedAt: serverTimestamp(),
      updatedByDeviceId: deviceMeta.deviceId,
      updatedByName: deviceMeta.name,
    });
    await setDoc(doc(db, 'userProfiles', user.uid), {
      uid: user.uid,
      activeGroupId: personalGroupId,
      displayName: displayName.slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `syncGroups/${personalGroupId}`);
  }
  return personalGroupId;
}
