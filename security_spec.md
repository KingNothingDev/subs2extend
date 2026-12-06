# Subs2extender Security Specification

## 1. Data Invariants
1. **Owner & Role Integrity**: Every submission in `/submissions/{submissionId}` must have `teacherUid == request.auth.uid` on creation, and `teacherUid` is immutable thereafter.
2. **PII Isolation**: `submissions` stores `teacherEmail`. Read (`get` and `list`) access is strictly restricted to the owning teacher (`resource.data.teacherUid == request.auth.uid`) or a verified administrator (`isAdmin()`).
3. **Strict Workflow State Transitions**: Teachers can only create submissions with `status == 'pending'` and cannot include admin fulfillment fields (`splFileName`, `roxFileName`, `processedByUid`, `processedAt`, `adminNote`). Only verified administrators can transition a submission to `status == 'completed'` and populate output file metadata.
4. **Master Gate on Subcollection Files**: Access to `/submissions/{submissionId}/files/{chunkId}` always verifies the parent submission via `get()`. Teachers can only create `roz` and `payment_slip` chunks while the parent submission is `pending` and owned by them. Only admins can create or replace `main_spl` and `rox` chunks.
5. **Verified Authentication & Anti-Spoofing**: All standard operations require `request.auth != null && request.auth.token.email_verified == true`. Bootstrapped admin access requires both the exact admin email and `email_verified == true`.
6. **Temporal Integrity & Path Hardening**: All document IDs on single-doc operations must match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and all `createdAt`/`updatedAt`/`processedAt` fields must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Create**: Teacher A submits a request with `teacherUid: "teacher-B-uid"`. Must be `PERMISSION_DENIED`.
2. **Self-Completing State Shortcut**: Teacher creates a submission with `status: "completed"` and fake `splFileName: "main.spl"`. Must be `PERMISSION_DENIED`.
3. **Shadow Field Injection**: Teacher creates a submission including an unauthorized extra field `isAdminApproved: true`. Must be `PERMISSION_DENIED`.
4. **Teacher Self-Fulfillment Update**: Teacher attempts to `update` their own submission to set `status: "completed"` and attach `splFileName` / `roxFileName`. Must be `PERMISSION_DENIED`.
5. **Cross-Tenant PII Read**: Teacher B attempts `get` or `list` on Teacher A's submission containing `teacherEmail`. Must be `PERMISSION_DENIED`.
6. **Email Spoofing Attack**: User with `email: "kingnothing5457@gmail.com"` but `email_verified: false` attempts to list all submissions or upload `main.spl`. Must be `PERMISSION_DENIED`.
7. **Unauthorized File Kind Upload by Teacher**: Teacher tries to upload a chunk with `fileKind: "main_spl"` under their own submission. Must be `PERMISSION_DENIED`.
8. **Orphaned File Chunk Creation**: User attempts to write to `/submissions/nonexistent-id/files/roz_0`. Must be `PERMISSION_DENIED`.
9. **Path ID Poisoning**: User attempts to create a submission with a 200-char or symbol-laden ID (`"../admin/hack$"`). Must be `PERMISSION_DENIED`.
10. **Value Poisoning / Oversized Payload**: User attempts to submit a `schoolCode` of 500 characters or invalid extension `malware.exe` for `rozFileName`. Must be `PERMISSION_DENIED`.
11. **Timestamp Forgery**: User attempts to create a submission with a backdated client timestamp instead of `serverTimestamp()`. Must be `PERMISSION_DENIED`.
12. **Privilege Escalation on `/admins`**: Non-admin teacher attempts to write `/admins/{theirUid}` to make themselves an admin. Must be `PERMISSION_DENIED`.
