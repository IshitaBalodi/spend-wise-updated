# SpendWise Phase 1 — Security Specification

## 1. Data Invariants
1. **Strict Single-Tenant Isolation**: Every document lives under `/users/{userId}`. No user may ever read, list, create, update, or delete any document belonging to another UID.
2. **Verified Email Requirement**: All profile and account reads/writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Immutable Ownership & Timestamps**: `uid` and `createdAt` are set once on creation (`uid == request.auth.uid`, `createdAt == request.time`) and cannot be altered on update. `updatedAt` must always equal `request.time`.
4. **Master Gate Parent Integrity**: An account under `/users/{userId}/accounts/{accountId}` can only be created if `/users/{userId}` exists after the transaction/batch (`existsAfter(...)`), and updated/deleted only if `/users/{userId}` currently exists (`exists(...)`).
5. **No Shadow Fields & Bounded Strings**: Every document strictly enforces `keys().hasAll(...) && keys().hasOnly(...)` on create and `diff().affectedKeys().hasOnly(...)` on update, with explicit type, enum, regex, and length checks.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Fail with PERMISSION_DENIED)
1. **Unauthenticated Profile Read**: `GET /users/userA` with `auth = null`.
2. **Cross-Tenant Profile Read (PII Leak)**: `GET /users/userA` as verified `userB`.
3. **Unverified Email Write**: `CREATE /users/userA` with `email_verified = false`.
4. **Identity Spoofing on Create**: `CREATE /users/userA` with `{ uid: "userB", ... }`.
5. **Shadow Field Injection on Profile**: `CREATE /users/userA` with extra key `{ isAdmin: true }`.
6. **Client Timestamp Forgery**: `CREATE /users/userA` with client-supplied `createdAt` != `request.time`.
7. **Immutable Field Tampering**: `UPDATE /users/userA` attempting to change `uid` or `createdAt`.
8. **Orphaned Account Creation**: `CREATE /users/userA/accounts/acc1` when `/users/userA` does not exist.
9. **ID Poisoning**: `CREATE /users/userA/accounts/invalid$id..with..chars` violating `^[a-zA-Z0-9_\-]+$`.
10. **Invalid Enum / Value Poisoning**: `CREATE /users/userA/accounts/acc1` with `type: "crypto_hack"` or 500-char `name`.
11. **Cross-Tenant Account List**: `LIST /users/userA/accounts` as verified `userB`.
12. **Unbounded Balance / Invalid Last4**: `UPDATE /users/userA/accounts/acc1` with `last4: "abcd"` or `openingBalance: "99999"`.
