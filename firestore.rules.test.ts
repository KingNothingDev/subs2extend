/**
 * Security Rule Verification Specification (Dirty Dozen Adversarial Suite)
 * Validates all 12 adversarial payloads against firestore.rules expectations.
 */

export interface AdversarialCase {
  id: number;
  name: string;
  actor: {
    uid: string;
    email: string;
    email_verified: boolean;
  };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedBy: string;
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Submission Create',
    actor: { uid: 'teacher-a', email: 'a@school.edu.my', email_verified: true },
    operation: 'create',
    path: '/submissions/sub-001',
    payload: {
      schoolCode: 'ABB6070',
      schoolShortName: 'SKAS',
      teacherUid: 'teacher-b',
      teacherName: 'Teacher A',
      teacherEmail: 'a@school.edu.my',
      status: 'pending',
      rozFileName: 'abb6070.roz',
      rozFileSize: 1024,
      rozChunkCount: 1,
      paymentSlipName: 'slip.jpg',
      paymentSlipMime: 'image/jpeg',
      paymentSlipSize: 2048,
      paymentSlipChunkCount: 1,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidSubmissionCreate: data.teacherUid == request.auth.uid',
  },
  {
    id: 2,
    name: 'Self-Completing State Shortcut',
    actor: { uid: 'teacher-a', email: 'a@school.edu.my', email_verified: true },
    operation: 'create',
    path: '/submissions/sub-002',
    payload: {
      schoolCode: 'ABB6070',
      schoolShortName: 'SKAS',
      teacherUid: 'teacher-a',
      teacherName: 'Teacher A',
      teacherEmail: 'a@school.edu.my',
      status: 'completed',
      rozFileName: 'abb6070.roz',
      rozFileSize: 1024,
      rozChunkCount: 1,
      paymentSlipName: 'slip.jpg',
      paymentSlipMime: 'image/jpeg',
      paymentSlipSize: 2048,
      paymentSlipChunkCount: 1,
      splFileName: 'main.spl',
      roxFileName: 'abb6070.rox',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidSubmissionCreate: status == "pending" && hasOnly(createKeys)',
  },
  {
    id: 3,
    name: 'Shadow Field Injection',
    actor: { uid: 'teacher-a', email: 'a@school.edu.my', email_verified: true },
    operation: 'create',
    path: '/submissions/sub-003',
    payload: {
      schoolCode: 'ABB6070',
      schoolShortName: 'SKAS',
      teacherUid: 'teacher-a',
      teacherName: 'Teacher A',
      teacherEmail: 'a@school.edu.my',
      status: 'pending',
      rozFileName: 'abb6070.roz',
      rozFileSize: 1024,
      rozChunkCount: 1,
      paymentSlipName: 'slip.jpg',
      paymentSlipMime: 'image/jpeg',
      paymentSlipSize: 2048,
      paymentSlipChunkCount: 1,
      isVerified: true,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidSubmissionCreate: data.keys().hasOnly(...)',
  },
  {
    id: 4,
    name: 'Teacher Self-Fulfillment Update',
    actor: { uid: 'teacher-a', email: 'a@school.edu.my', email_verified: true },
    operation: 'update',
    path: '/submissions/sub-001',
    payload: {
      status: 'completed',
      splFileName: 'main.spl',
      splFileSize: 512,
      splChunkCount: 1,
      roxFileName: 'out.rox',
      roxFileSize: 512,
      roxChunkCount: 1,
      processedByUid: 'teacher-a',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'allow update requires isAdmin()',
  },
  {
    id: 5,
    name: 'Cross-Tenant PII Read',
    actor: { uid: 'teacher-b', email: 'b@school.edu.my', email_verified: true },
    operation: 'get',
    path: '/submissions/sub-owned-by-a',
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'allow get requires isAdmin() || existing().teacherUid == request.auth.uid',
  },
  {
    id: 6,
    name: 'Email Spoofing Attack (Unverified Admin Email)',
    actor: { uid: 'attacker', email: 'kingnothing5457@gmail.com', email_verified: false },
    operation: 'list',
    path: '/submissions',
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isVerifiedUser() && isBootstrappedAdmin() require email_verified == true',
  },
  {
    id: 7,
    name: 'Unauthorized main_spl File Chunk Upload by Teacher',
    actor: { uid: 'teacher-a', email: 'a@school.edu.my', email_verified: true },
    operation: 'create',
    path: '/submissions/sub-001/files/main_spl_0',
    payload: {
      fileKind: 'main_spl',
      chunkIndex: 0,
      totalChunks: 1,
      data: 'SGVsbG8=',
      uploadedByUid: 'teacher-a',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'Teacher chunk create restricts fileKind in ["roz", "payment_slip"]',
  },
  {
    id: 8,
    name: 'Orphaned File Chunk Creation',
    actor: { uid: 'teacher-a', email: 'a@school.edu.my', email_verified: true },
    operation: 'create',
    path: '/submissions/missing-parent/files/roz_0',
    payload: {
      fileKind: 'roz',
      chunkIndex: 0,
      totalChunks: 1,
      data: 'SGVsbG8=',
      uploadedByUid: 'teacher-a',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'Master Gate exists(/databases/$(database)/documents/submissions/$(submissionId))',
  },
  {
    id: 9,
    name: 'Path ID Poisoning',
    actor: { uid: 'teacher-a', email: 'a@school.edu.my', email_verified: true },
    operation: 'create',
    path: '/submissions/invalid$id..hack',
    payload: { schoolCode: 'ABB6070' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidId(submissionId) regex ^[a-zA-Z0-9_\\-]+$',
  },
  {
    id: 10,
    name: 'Value Poisoning & Invalid Extension',
    actor: { uid: 'teacher-a', email: 'a@school.edu.my', email_verified: true },
    operation: 'create',
    path: '/submissions/sub-010',
    payload: {
      schoolCode: 'A'.repeat(200),
      rozFileName: 'malware.exe',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidSubmissionBase: schoolCode.size() <= 20 && rozFileName.matches("^.+\\.[rR][oO][zZ]$")',
  },
  {
    id: 11,
    name: 'Timestamp Forgery',
    actor: { uid: 'teacher-a', email: 'a@school.edu.my', email_verified: true },
    operation: 'create',
    path: '/submissions/sub-011',
    payload: {
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 12,
    name: 'Privilege Escalation on /admins',
    actor: { uid: 'teacher-a', email: 'a@school.edu.my', email_verified: true },
    operation: 'create',
    path: '/admins/teacher-a',
    payload: {
      email: 'a@school.edu.my',
      addedByUid: 'teacher-a',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: '/admins/{adminUid} create strictly requires isAdmin()',
  },
];
