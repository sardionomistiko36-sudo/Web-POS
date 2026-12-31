# Security Spec — KaryaTerpadu Firestore Rules

## 1. Data Invariants
1. Every document write requires `request.auth != null && request.auth.token.email_verified == true`.
2. Bootstrapped Super Admin (`sardionomistiko36@guru.smk.belajar.id`) requires `email_verified == true` before elevated access is granted.
3. Self-registered users cannot assign elevated roles (`super_admin`, `admin`, `kasir`, `operator`, `teknisi`, `fotografer`). Non-bootstrapped users always start as `viewer` and `active: true` (or `admin` updates their role).
4. Financial records (`transactions`), `auditLogs`, and `stockMovements` cannot be permanently deleted (`allow delete: if false`). Corrections use status `'void'` with audit trail.
5. Every `create` requires `createdAt == request.time`, and every `update` requires `updatedAt == request.time` (where applicable) and wraps all logic in `isValid[Entity](incoming())`.
6. Every `update` explicitly constrains changed keys with `affectedKeys().hasOnly([...])`.
7. Biometric `faceSamples` can only be read/written by admins/super_admins, and `users` PII is restricted to owner or admin/super_admin.

## 2. Dirty Dozen Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unverified Admin Email Spoof**: `{ email: "sardionomistiko36@guru.smk.belajar.id", email_verified: false }` reading `/users`.
2. **Self-Assigned Super Admin**: New user calling `create /users/{uid}` with `{ role: "super_admin" }`.
3. **Shadow Field Injection on Transaction**: Creating `/transactions/{id}` with extra field `{ bypassAudit: true }`.
4. **Delete Financial Record**: Calling `delete /transactions/{id}` even as Super Admin.
5. **Modify Audit Log**: Calling `update /auditLogs/{id}` or `delete /auditLogs/{id}`.
6. **Spoofed Actor on Audit Log**: Creating `/auditLogs/{id}` with `actorUid != request.auth.uid`.
7. **Forged Timestamp**: Creating `/products/{id}` with client-supplied `createdAt: "2020-01-01"`.
8. **ID Poisoning**: Creating `/customers/{1500_char_id}`.
9. **Oversized String**: Creating `/printOrders/{id}` with `notes` > 400 chars.
10. **Cross-User PII Read**: Non-admin user reading another user's `/users/{otherUid}` or `/faceSamples/{sampleId}`.
11. **Value Poisoning on Update**: Updating `/products/{id}` setting `stock: "not-a-number"`.
12. **Blanket Unauthenticated List**: Reading `/transactions` or `/customers` without authentication.
