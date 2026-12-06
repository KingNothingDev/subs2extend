import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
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
    throw new Error('School code must be 2–20 uppercase letters, digits, or hyphens (e.g. ABB6070).');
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

  const rozChunks = await blobToBase64Chunks(input.rozFile);
  if (rozChunks.length > VALIDATION.MAX_CHUNKS_BINARY) {
    throw new Error('The .roz file exceeds the maximum supported size.');
  }

  const preparedSlip = await preparePaymentSlipImage(input.paymentSlipFile);
  if (preparedSlip.size <= 0 || preparedSlip.size > VALIDATION.MAX_IMAGE_FILE_BYTES) {
    throw new Error('Payment slip image must be under 5 MB.');
  }
  const slipChunks = await blobToBase64Chunks(preparedSlip.blob);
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

  try {
    await setDoc(doc(db, 'submissions', submissionId), {
      schoolCode,
      schoolShortName,
      teacherUid: user.uid,
      teacherName,
      teacherEmail,
      status: 'pending',
      rozFileName,
      rozFileSize: input.rozFile.size,
      rozChunkCount: rozChunks.length,
      paymentSlipName: preparedSlip.name,
      paymentSlipMime: preparedSlip.mime,
      paymentSlipSize: preparedSlip.size,
      paymentSlipChunkCount: slipChunks.length,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, subPath);
  }

  const totalSteps = rozChunks.length + slipChunks.length;
  let completedSteps = 0;

  try {
    for (let i = 0; i < rozChunks.length; i++) {
      const chunkId = `roz_${i}`;
      const chunkPath = `${subPath}/files/${chunkId}`;
      try {
        await setDoc(doc(db, 'submissions', submissionId, 'files', chunkId), {
          fileKind: 'roz' satisfies FileKind,
          chunkIndex: i,
          totalChunks: rozChunks.length,
          data: rozChunks[i],
          uploadedByUid: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, chunkPath);
      }
      completedSteps++;
      const pct = 25 + Math.round((completedSteps / totalSteps) * 70);
      input.onProgress?.(`Uploading ${rozFileName} (${i + 1}/${rozChunks.length})…`, pct);
    }

    for (let i = 0; i < slipChunks.length; i++) {
      const chunkId = `payment_slip_${i}`;
      const chunkPath = `${subPath}/files/${chunkId}`;
      try {
        await setDoc(doc(db, 'submissions', submissionId, 'files', chunkId), {
          fileKind: 'payment_slip' satisfies FileKind,
          chunkIndex: i,
          totalChunks: slipChunks.length,
          data: slipChunks[i],
          uploadedByUid: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, chunkPath);
      }
      completedSteps++;
      const pct = 25 + Math.round((completedSteps / totalSteps) * 70);
      input.onProgress?.(
        `Uploading payment slip (${i + 1}/${slipChunks.length})…`,
        pct,
      );
    }
  } catch (err) {
    // Clean up partial submission if a chunk fails
    await deleteSubmissionWithFiles(submissionId).catch(() => undefined);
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
    blobToBase64Chunks(input.splFile),
    blobToBase64Chunks(input.roxFile),
  ]);

  if (splChunks.length > VALIDATION.MAX_CHUNKS_BINARY) {
    throw new Error('The main.spl file exceeds the maximum supported size.');
  }
  if (roxChunks.length > VALIDATION.MAX_CHUNKS_BINARY) {
    throw new Error('The .rox file exceeds the maximum supported size.');
  }

  const subId = input.submission.id;
  const filesColPath = `submissions/${subId}/files`;

  // Remove any previously uploaded main_spl / rox chunks if admin is replacing files
  if (input.submission.status === 'completed') {
    input.onProgress?.('Cleaning previous output files…', 20);
    try {
      const existingSnap = await getDocs(
        query(
          collection(db, 'submissions', subId, 'files'),
          where('fileKind', 'in', ['main_spl', 'rox']),
        ),
      );
      for (const existingDoc of existingSnap.docs) {
        await deleteDoc(existingDoc.ref);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, filesColPath);
    }
  }

  const totalChunks = splChunks.length + roxChunks.length;
  let uploaded = 0;

  for (let i = 0; i < splChunks.length; i++) {
    const chunkId = `main_spl_${i}`;
    const chunkPath = `${filesColPath}/${chunkId}`;
    try {
      await setDoc(doc(db, 'submissions', subId, 'files', chunkId), {
        fileKind: 'main_spl' satisfies FileKind,
        chunkIndex: i,
        totalChunks: splChunks.length,
        data: splChunks[i],
        uploadedByUid: user.uid,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, chunkPath);
    }
    uploaded++;
    input.onProgress?.(
      `Uploading ${splFileName} (${i + 1}/${splChunks.length})…`,
      25 + Math.round((uploaded / totalChunks) * 60),
    );
  }

  for (let i = 0; i < roxChunks.length; i++) {
    const chunkId = `rox_${i}`;
    const chunkPath = `${filesColPath}/${chunkId}`;
    try {
      await setDoc(doc(db, 'submissions', subId, 'files', chunkId), {
        fileKind: 'rox' satisfies FileKind,
        chunkIndex: i,
        totalChunks: roxChunks.length,
        data: roxChunks[i],
        uploadedByUid: user.uid,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, chunkPath);
    }
    uploaded++;
    input.onProgress?.(
      `Uploading ${roxFileName} (${i + 1}/${roxChunks.length})…`,
      25 + Math.round((uploaded / totalChunks) * 60),
    );
  }

  input.onProgress?.('Publishing files to teacher…', 92);

  const subPath = `submissions/${subId}`;
  try {
    await updateDoc(doc(db, 'submissions', subId), {
      status: 'completed',
      splFileName,
      splFileSize: input.splFile.size,
      splChunkCount: splChunks.length,
      roxFileName,
      roxFileSize: input.roxFile.size,
      roxChunkCount: roxChunks.length,
      adminNote,
      processedByUid: user.uid,
      processedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, subPath);
  }

  input.onProgress?.('Files released to teacher.', 100);
}

export async function fetchSubmissionFileBlob(
  submissionId: string,
  fileKind: FileKind,
  mimeType = 'application/octet-stream',
): Promise<Blob> {
  const path = `submissions/${submissionId}/files`;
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

export async function deleteSubmissionWithFiles(submissionId: string): Promise<void> {
  const filesPath = `submissions/${submissionId}/files`;
  try {
    const snap = await getDocs(collection(db, 'submissions', submissionId, 'files'));
    for (const chunkDoc of snap.docs) {
      await deleteDoc(chunkDoc.ref);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, filesPath);
  }

  const subPath = `submissions/${submissionId}`;
  try {
    await deleteDoc(doc(db, 'submissions', submissionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, subPath);
  }
}
