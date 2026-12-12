# SparKüche Sync Security Specification

## 1. Data Invariants
- Every `userProfiles/{userId}` document is strictly private to `request.auth.uid == userId`, with `list` disabled.
- Every `syncGroups/{groupId}` document has an immutable `ownerUid` matching its creator, contains `ownerUid` inside `memberUids` (`size <= 12`), and allows reads/lists only for authenticated members in `memberUids`.
- Joining an existing `syncGroups/{groupId}` as a non-member requires providing a valid, unexpired `pairingCodes/{joiningCode}` document whose `groupId` matches `{groupId}`, restricting mutated keys strictly to `['memberUids', 'joiningCode', 'updatedAt']` and appending only `request.auth.uid`.
- Every `syncGroups/{groupId}/devices/{deviceId}` document inherits membership via the parent `syncGroups/{groupId}` Master Gate (`get()`), enforces `ownerUid` immutability, and limits cross-member updates strictly to Spotify-Connect-style handoff fields (`commandTab`, `commandView`, `commandNonce`, `commandFrom`, `lastSeenAt`).
- Every `pairingCodes/{codeId}` document forbids `list` and `update`, enforces `6..12` char IDs matching `^[a-zA-Z0-9_-]+$`, and caps lifetime to <= 60 minutes from server `request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. Unauthenticated read or write on `/syncGroups/{groupId}`.
2. User with `email_verified == false` attempting any write to `/syncGroups` or `/pairingCodes`.
3. Non-member reading or listing `/syncGroups/{groupId}` or `/syncGroups/{groupId}/devices`.
4. `list` query on `/pairingCodes` attempting to enumerate active pairing codes.
5. Creating `/userProfiles/{otherUid}` with `uid != request.auth.uid`.
6. Updating `/syncGroups/{groupId}` with an extra ghost field (`isAdmin: true`) — rejected by `hasOnly(...)`.
7. Changing `ownerUid` on an existing `/syncGroups/{groupId}` or `/devices/{deviceId}`.
8. Joining `/syncGroups/{groupId}` using an expired `pairingCodes/{codeId}` (`expiresAtMs <= request.time.toMillis()`).
9. Joining `/syncGroups/{groupId}` using a pairing code issued for a different `groupId`.
10. Joining `/syncGroups/{groupId}` while injecting `state` or `name` modifications in the same write.
11. Sending a 1.5KB string inside `deviceId` or `groupId` — rejected by `isValidId()`.
12. Setting a non-owner device's `name` or `activeTab` from another household member (only handoff command fields allowed cross-member).
