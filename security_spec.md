# Renewly Security Specification (Phase 0)

## 1. Data Invariants
1. Every `/users/{userId}` document belongs exclusively to `request.auth.uid == userId`, contains verified user PII (`email`), and starts with `plan == 'free'`. Users cannot self-escalate `plan` to `'pro'` or `'business'` via client writes.
2. Every `/users/{userId}/renewals/{renewalId}` record cannot exist without a parent `/users/{userId}` document (`exists()`), must bind `ownerId == request.auth.uid == userId`, and cannot be read, listed, created, updated, or deleted by any other user.
3. All document IDs (`userId`, `renewalId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` characters.
4. All strings enforce strict `.size()` bounds (`name <= 100`, `provider <= 80`, `notes <= 500`, `email <= 160`) and `startDate`/`expirationDate` must match `^\d{4}-\d{2}-\d{2}$`.
5. Server timestamps (`createdAt == request.time` on create; `updatedAt == request.time` on create and update; `createdAt` immutable on update) are strictly enforced.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: Attempt `get` / `create` on `/users/uid1/renewals/r1` with `auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Bypass**: Authenticated token with `email_verified: false` attempting `create` on `/users/uid1` -> `PERMISSION_DENIED`.
3. **Cross-Tenant Read**: User `uid2` attempting `get` or `list` on `/users/uid1` or `/users/uid1/renewals` -> `PERMISSION_DENIED`.
4. **Cross-Tenant Identity Spoof**: User `uid1` creating `/users/uid1/renewals/r1` with `ownerId: "uid2"` -> `PERMISSION_DENIED`.
5. **Self-Assigned Plan Escalation (Create)**: User `uid1` creating `/users/uid1` with `plan: "business"` -> `PERMISSION_DENIED`.
6. **Self-Assigned Plan Escalation (Update)**: User `uid1` updating `/users/uid1` to change `plan` from `"free"` to `"pro"` -> `PERMISSION_DENIED`.
7. **Shadow Field Injection**: User `uid1` creating/updating a renewal with an unapproved field `isVerified: true` -> `PERMISSION_DENIED`.
8. **Path ID Poisoning**: User `uid1` creating `/users/uid1/renewals/bad$id!with*spaces` -> `PERMISSION_DENIED`.
9. **Oversized String / DoW Attack**: User `uid1` writing a 10,000-char `notes` string -> `PERMISSION_DENIED`.
10. **Invalid Price / Type Poisoning**: User `uid1` writing `price: -50` or `price: "free"` -> `PERMISSION_DENIED`.
11. **Timestamp Forgery**: User `uid1` writing a backdated `createdAt` or `updatedAt` instead of `request.time` -> `PERMISSION_DENIED`.
12. **Immortal Field Tampering**: User `uid1` updating an existing renewal to mutate `createdAt` or `ownerId` -> `PERMISSION_DENIED`.
