import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  VALIDATION,
  type FileKind,
  type SubmissionRecord,
} from '../types';
import {
  blobToBase64Chunks,
  chunksToBlob,
  preparePaymentSlipImage,
  sanitizeFileName,
} from './files';
import {
  buildDocumentName,
  intVal,
  restCommitWrites,
  restGetDocument,
  strVal,
} from './firestoreRest';

function generateSubmissionId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `sub_${Date.now()}_${rand}`;
}

export async function checkIsAdmin(
  uid: string,
  email: string | null,
  emailVerified: boolean,
): Promise<boolean> {
  if (!emailVerified) return false;
  if (email && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  const path = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export interface CreateSubmissionInput {
  schoolCode: string;
  schoolShortName: string;
  rozFile: File;
  paymentSlipFile: File;
  onProgress?: (label: string, percent: number) => void;
}

export async function createTeacherSubmission(
  input: CreateSubmissionInput,
): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('You must be signed in to submit a request.');
  }

  const schoolCode = input.schoolCode.trim().toUpperCase();
  const schoolShortName = input.schoolShortName.trim();
  const rozFileName = sanitizeFileName(input.rozFile.name, 'timetable.roz');

  if (
    schoolCode.length < VALIDATION.SCHOOL_CODE_MIN ||
    schoolCode.length > VALIDATION.SCHOOL_CODE_MAX ||
    !VALIDATION.SCHOOL_CODE_REGEX.test(schoolCode)
  ) {
    throw new Error('School code must be 2–20 uppercase letters, digits, or hyphens (e.g. ABC1234).');
  }
  if (
    schoolShortName.length < VALIDATION.SCHOOL_SHORT_NAME_MIN ||
    schoolShortName.length > VALIDATION.SCHOOL_SHORT_NAME_MAX ||
    !VALIDATION.SCHOOL_SHORT_NAME_REGEX.test(schoolShortName)
  ) {
    throw new Error('School short name must be 1–40 valid characters (e.g. SKAS).');
  }
  if (!VALIDATION.ROZ_FILE_REGEX.test(rozFileName)) {
    throw new Error('Timetable file must end with the .roz extension.');
  }
  if (input.rozFile.size <= 0 || input.rozFile.size > VALIDATION.MAX_BINARY_FILE_BYTES) {
    throw new Error('The .roz file must be between 1 byte and 10 MB.');
  }

  input.onProgress?.('Preparing .roz file and payment slip…', 10);

  const [rozChunks, preparedSlip] = await Promise.all([
    blobToBase64Chunks(input.rozFile, VALIDATION.MAX_CHUNKS_BINARY),
    preparePaymentSlipImage(input.paymentSlipFile),
  ]);

  if (rozChunks.length > VALIDATION.MAX_CHUNKS_BINARY) {
    throw new Error('The .roz file exceeds the maximum supported size.');
  }
  if (preparedSlip.size <= 0 || preparedSlip.size > VALIDATION.MAX_IMAGE_FILE_BYTES) {
    throw new Error('Payment slip image must be under 5 MB.');
  }
  const slipChunks = await blobToBase64Chunks(preparedSlip.blob, VALIDATION.MAX_CHUNKS_IMAGE);
  if (slipChunks.length > VALIDATION.MAX_CHUNKS_IMAGE) {
    throw new Error('Payment slip image exceeds the maximum supported size.');
  }

  const submissionId = generateSubmissionId();
  const subPath = `submissions/${submissionId}`;
  const teacherName = (user.displayName?.trim() || user.email.split('@')[0] || 'Teacher').slice(
    0,
    100,
  );
  const teacherEmail = user.email.trim().slice(0, 150);

  input.onProgress?.('Creating submission record…', 25);

  await restCommitWrites(
    [
      {
        update: {
          name: buildDocumentName(subPath),
          fields: {
            schoolCode: strVal(schoolCode),
            schoolShortName: strVal(schoolShortName),
            teacherUid: strVal(user.uid),
            teacherName: strVal(teacherName),
            teacherEmail: strVal(teacherEmail),
            status: strVal('pending'),
            rozFileName: strVal(rozFileName),
            rozFileSize: intVal(input.rozFile.size),
            rozChunkCount: intVal(rozChunks.length),
            paymentSlipName: strVal(preparedSlip.name),
            paymentSlipMime: strVal(preparedSlip.mime),
            paymentSlipSize: intVal(preparedSlip.size),
            paymentSlipChunkCount: intVal(slipChunks.length),
          },
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
        currentDocument: { exists: false },
      },
    ],
    OperationType.CREATE,
    subPath,
    'creating submission record',
  );

  const chunkTasks: Array<{
    chunkId: string;
    fileKind: FileKind;
    chunkIndex: number;
    totalChunks: number;
    data: string;
    label: string;
  }> = [
    ...rozChunks.map((data, i) => ({
      chunkId: `roz_${i}`,
      fileKind: 'roz' as const,
      chunkIndex: i,
      totalChunks: rozChunks.length,
      data,
      label: rozFileName,
    })),
    ...slipChunks.map((data, i) => ({
      chunkId: `payment_slip_${i}`,
      fileKind: 'payment_slip' as const,
      chunkIndex: i,
      totalChunks: slipChunks.length,
      data,
      label: 'payment slip',
    })),
  ];

  const totalSteps = chunkTasks.length;
  let completedSteps = 0;

  try {
    for (const task of chunkTasks) {
      const chunkPath = `${subPath}/files/${task.chunkId}`;
      await restCommitWrites(
        [
          {
            update: {
              name: buildDocumentName(chunkPath),
              fields: {
                fileKind: strVal(task.fileKind),
                chunkIndex: intVal(task.chunkIndex),
                totalChunks: intVal(task.totalChunks),
                data: strVal(task.data),
                uploadedByUid: strVal(user.uid),
              },
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: false },
          },
        ],
        OperationType.CREATE,
        chunkPath,
        `uploading ${task.label}`,
      );
      completedSteps++;
      const pct = 25 + Math.round((completedSteps / totalSteps) * 70);
      input.onProgress?.(`Uploading ${task.label} (${completedSteps}/${totalSteps})…`, pct);
    }
  } catch (err) {
    await deleteSubmissionWithFiles(submissionId, {
      rozChunkCount: rozChunks.length,
      paymentSlipChunkCount: slipChunks.length,
    }).catch(() => undefined);
    throw err;
  }

  input.onProgress?.('Submission complete.', 100);
  return submissionId;
}

export interface FulfillSubmissionInput {
  submission: SubmissionRecord;
  splFile: File;
  roxFile: File;
  adminNote: string;
  onProgress?: (label: string, percent: number) => void;
}

export async function fulfillAdminSubmission(
  input: FulfillSubmissionInput,
): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Admin authentication required.');
  }

  const splFileName = sanitizeFileName(input.splFile.name, 'main.spl');
  const roxFileName = sanitizeFileName(input.roxFile.name, 'output.rox');
  const adminNote = input.adminNote.trim().slice(0, VALIDATION.MAX_ADMIN_NOTE_LENGTH);

  if (!VALIDATION.SPL_FILE_REGEX.test(splFileName)) {
    throw new Error('First admin file must be a .spl file (e.g. main.spl).');
  }
  if (!VALIDATION.ROX_FILE_REGEX.test(roxFileName)) {
    throw new Error('Second admin file must end with the .rox extension.');
  }
  if (input.splFile.size <= 0 || input.splFile.size > VALIDATION.MAX_BINARY_FILE_BYTES) {
    throw new Error('The main.spl file must be between 1 byte and 10 MB.');
  }
  if (input.roxFile.size <= 0 || input.roxFile.size > VALIDATION.MAX_BINARY_FILE_BYTES) {
    throw new Error('The .rox file must be between 1 byte and 10 MB.');
  }

  input.onProgress?.('Encoding main.spl and .rox files…', 10);

  const [splChunks, roxChunks] = await Promise.all([
    blobToBase64Chunks(input.splFile, VALIDATION.MAX_CHUNKS_BINARY),
    blobToBase64Chunks(input.roxFile, VALIDATION.MAX_CHUNKS_BINARY),
  ]);

  if (splChunks.length > VALIDATION.MAX_CHUNKS_BINARY) {
    throw new Error('The main.spl file exceeds the maximum supported size.');
  }
  if (roxChunks.length > VALIDATION.MAX_CHUNKS_BINARY) {
    throw new Error('The .rox file exceeds the maximum supported size.');
  }

  const subId = input.submission.id;
  const filesColPath = `submissions/${subId}/files`;
  const isReplacing = input.submission.status === 'completed';

  const chunkTasks: Array<{
    chunkId: string;
    fileKind: FileKind;
    chunkIndex: number;
    totalChunks: number;
    data: string;
    label: string;
  }> = [
    ...splChunks.map((data, i) => ({
      chunkId: `main_spl_${i}`,
      fileKind: 'main_spl' as const,
      chunkIndex: i,
      totalChunks: splChunks.length,
      data,
      label: splFileName,
    })),
    ...roxChunks.map((data, i) => ({
      chunkId: `rox_${i}`,
      fileKind: 'rox' as const,
      chunkIndex: i,
      totalChunks: roxChunks.length,
      data,
      label: roxFileName,
    })),
  ];

  const totalChunks = chunkTasks.length;
  let uploaded = 0;

  input.onProgress?.(
    isReplacing ? 'Replacing main.spl and .rox files…' : 'Uploading main.spl and .rox files…',
    18,
  );

  // Direct Firestore REST commit writes one chunk per HTTP POST (no WebChannel stream stalling)
  for (const task of chunkTasks) {
    const chunkPath = `${filesColPath}/${task.chunkId}`;
    await restCommitWrites(
      [
        {
          update: {
            name: buildDocumentName(chunkPath),
            fields: {
              fileKind: strVal(task.fileKind),
              chunkIndex: intVal(task.chunkIndex),
              totalChunks: intVal(task.totalChunks),
              data: strVal(task.data),
              uploadedByUid: strVal(user.uid),
            },
          },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          ],
        },
      ],
      OperationType.WRITE,
      chunkPath,
      `uploading ${task.label}`,
    );
    uploaded++;
    input.onProgress?.(
      `${isReplacing ? 'Replacing' : 'Uploading'} ${task.label} (${uploaded}/${totalChunks})…`,
      18 + Math.round((uploaded / totalChunks) * 68),
    );
  }

  input.onProgress?.('Publishing files to teacher…', 90);

  const subPath = `submissions/${subId}`;
  await restCommitWrites(
    [
      {
        update: {
          name: buildDocumentName(subPath),
          fields: {
            status: strVal('completed'),
            splFileName: strVal(splFileName),
            splFileSize: intVal(input.splFile.size),
            splChunkCount: intVal(splChunks.length),
            roxFileName: strVal(roxFileName),
            roxFileSize: intVal(input.roxFile.size),
            roxChunkCount: intVal(roxChunks.length),
            adminNote: strVal(adminNote),
            processedByUid: strVal(user.uid),
          },
        },
        updateMask: {
          fieldPaths: [
            'status',
            'splFileName',
            'splFileSize',
            'splChunkCount',
            'roxFileName',
            'roxFileSize',
            'roxChunkCount',
            'adminNote',
            'processedByUid',
          ],
        },
        updateTransforms: [
          { fieldPath: 'processedAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
        currentDocument: { exists: true },
      },
    ],
    OperationType.UPDATE,
    subPath,
    'publishing submission update',
  );

  // Remove any surplus trailing chunks in a single atomic REST commit if new file has fewer chunks
  if (isReplacing) {
    const prevSplChunks = input.submission.splChunkCount ?? 0;
    const prevRoxChunks = input.submission.roxChunkCount ?? 0;
    const surplusDeletes: Array<{ delete: string }> = [];
    for (let i = splChunks.length; i < prevSplChunks; i++) {
      surplusDeletes.push({ delete: buildDocumentName(`${filesColPath}/main_spl_${i}`) });
    }
    for (let i = roxChunks.length; i < prevRoxChunks; i++) {
      surplusDeletes.push({ delete: buildDocumentName(`${filesColPath}/rox_${i}`) });
    }
    if (surplusDeletes.length > 0) {
      input.onProgress?.('Cleaning up unused file chunks…', 95);
      await restCommitWrites(
        surplusDeletes,
        OperationType.DELETE,
        filesColPath,
        'cleaning up unused file chunks',
      ).catch(() => undefined);
    }
  }

  input.onProgress?.('Files released to teacher.', 100);
}

export async function fetchSubmissionFileBlob(
  submissionId: string,
  fileKind: FileKind,
  mimeType = 'application/octet-stream',
  expectedChunkCount?: number,
): Promise<Blob> {
  const path = `submissions/${submissionId}/files`;

  // Fast path: direct HTTPS GET per deterministic chunk ID via Firestore REST API
  if (typeof expectedChunkCount === 'number' && expectedChunkCount > 0) {
    const chunks: Array<{ chunkIndex: number; data: string }> = [];
    let allFound = true;
    for (let i = 0; i < expectedChunkCount; i++) {
      const chunkDoc = await restGetDocument(
        `${path}/${fileKind}_${i}`,
        `downloading ${fileKind}`,
      );
      if (!chunkDoc || !chunkDoc.fields) {
        allFound = false;
        break;
      }
      const chunkIdxField = chunkDoc.fields.chunkIndex;
      const dataField = chunkDoc.fields.data;
      if (
        !chunkIdxField ||
        !('integerValue' in chunkIdxField) ||
        !dataField ||
        !('stringValue' in dataField)
      ) {
        allFound = false;
        break;
      }
      chunks.push({
        chunkIndex: Number(chunkIdxField.integerValue),
        data: dataField.stringValue,
      });
    }
    if (allFound) {
      return chunksToBlob(chunks, mimeType);
    }
  }

  // Fallback query when expectedChunkCount isn't available
  try {
    const snap = await getDocs(
      query(
        collection(db, 'submissions', submissionId, 'files'),
        where('fileKind', '==', fileKind),
      ),
    );
    if (snap.empty) {
      throw new Error(`Requested file (${fileKind}) could not be found.`);
    }
    const chunks = snap.docs.map((d) => {
      const data = d.data();
      return {
        chunkIndex: Number(data.chunkIndex),
        data: String(data.data),
      };
    });
    return chunksToBlob(chunks, mimeType);
  } catch (error) {
    if (error instanceof Error && error.message.includes('could not be found')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface KnownChunkCounts {
  rozChunkCount?: number;
  paymentSlipChunkCount?: number;
  splChunkCount?: number;
  roxChunkCount?: number;
}

export async function deleteSubmissionWithFiles(
  submissionId: string,
  knownCounts?: KnownChunkCounts,
): Promise<void> {
  const filesPath = `submissions/${submissionId}/files`;
  const chunkDeletes: Array<{ delete: string }> = [];

  if (knownCounts) {
    for (let i = 0; i < (knownCounts.rozChunkCount ?? 0); i++) {
      chunkDeletes.push({ delete: buildDocumentName(`${filesPath}/roz_${i}`) });
    }
    for (let i = 0; i < (knownCounts.paymentSlipChunkCount ?? 0); i++) {
      chunkDeletes.push({ delete: buildDocumentName(`${filesPath}/payment_slip_${i}`) });
    }
    for (let i = 0; i < (knownCounts.splChunkCount ?? 0); i++) {
      chunkDeletes.push({ delete: buildDocumentName(`${filesPath}/main_spl_${i}`) });
    }
    for (let i = 0; i < (knownCounts.roxChunkCount ?? 0); i++) {
      chunkDeletes.push({ delete: buildDocumentName(`${filesPath}/rox_${i}`) });
    }
  } else {
    try {
      const snap = await getDocs(collection(db, 'submissions', submissionId, 'files'));
      for (const chunkDoc of snap.docs) {
        chunkDeletes.push({ delete: buildDocumentName(`${filesPath}/${chunkDoc.id}`) });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, filesPath);
    }
  }

  // Delete chunks first while parent submission doc still exists (required by firestore.rules)
  if (chunkDeletes.length > 0) {
    await restCommitWrites(
      chunkDeletes,
      OperationType.DELETE,
      filesPath,
      'removing submission files',
    );
  }

  const subPath = `submissions/${submissionId}`;
  await restCommitWrites(
    [{ delete: buildDocumentName(subPath) }],
    OperationType.DELETE,
    subPath,
    'deleting submission record',
  );
}
