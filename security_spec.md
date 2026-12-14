# SparKüche Sync Security Specification

## 1. Data Invariants
- Every `userProfiles/{userId}` document is strictly private to `request.auth.uid == userId` (with `list` disabled), and creating or updating it requires either a verified host admin (`ledges.tahr382@eagereverest.com`, `someone.faule@gmail.com`, or `cliffs.plane8692@eagereverest.com`) or verified membership in `incoming().activeGroupId`.
- Every `syncGroups/{groupId}` document can only be created by a verified host admin (`ledges.tahr382@eagereverest.com`, `someone.faule@gmail.com`, or `cliffs.plane8692@eagereverest.com`), has an immutable `ownerUid` matching its creator, contains `ownerUid` inside `memberUids` (`size <= 12`), and allows reads/lists only for authenticated members in `memberUids`.
- Joining an existing `syncGroups/{groupId}` as a non-member requires providing a valid, unexpired `pairingCodes/{joiningCode}` document whose `groupId` matches `{groupId}`, restricting mutated keys strictly to `['memberUids', 'joiningCode', 'updatedAt']` and appending only `request.auth.uid`.
- Every `syncGroups/{groupId}/devices/{deviceId}` document inherits membership via the parent `syncGroups/{groupId}` Master Gate (`get()`), enforces `ownerUid` immutability, and limits cross-member updates strictly to Spotify-Connect-style handoff fields (`commandTab`, `commandView`, `commandNonce`, `commandFrom`, `lastSeenAt`).
- Every `pairingCodes/{codeId}` document forbids `list` and `update`, enforces `6..12` char IDs matching `^[a-zA-Z0-9_-]+$`, and caps lifetime to <= 60 minutes from server `request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. Unauthenticated read or write on `/syncGroups/{groupId}`.
2. User with `email_verified == false` attempting any write to `/syncGroups` or `/pairingCodes`.
3. Non-admin verified user without an invitation attempting to create a new `/syncGroups/{groupId}` or `/userProfiles/{uid}` for a group they do not belong to.
4. Non-member reading or listing `/syncGroups/{groupId}` or `/syncGroups/{groupId}/devices`.
5. `list` query on `/pairingCodes` attempting to enumerate active pairing codes.
6. Creating `/userProfiles/{otherUid}` with `uid != request.auth.uid`.
7. Updating `/syncGroups/{groupId}` with an extra ghost field (`isAdmin: true`) — rejected by `hasOnly(...)`.
8. Changing `ownerUid` on an existing `/syncGroups/{groupId}` or `/devices/{deviceId}`.
9. Joining `/syncGroups/{groupId}` using an expired `pairingCodes/{codeId}` (`expiresAtMs <= request.time.toMillis()`).
10. Joining `/syncGroups/{groupId}` using a pairing code issued for a different `groupId`.
11. Joining `/syncGroups/{groupId}` while injecting `state` or `name` modifications in the same write.
12. Sending a 1.5KB string inside `deviceId` or `groupId` — rejected by `isValidId()`, or setting a non-owner device's `name` / `activeTab` from another household member.
