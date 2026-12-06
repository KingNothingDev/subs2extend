import type { Timestamp } from 'firebase/firestore';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'kingnothing5457@gmail.com';

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const VALIDATION = {
  SCHOOL_CODE_MIN: 2,
  SCHOOL_CODE_MAX: 20,
  SCHOOL_CODE_REGEX: /^[A-Z0-9-]+$/,
  SCHOOL_SHORT_NAME_MIN: 1,
  SCHOOL_SHORT_NAME_MAX: 40,
  SCHOOL_SHORT_NAME_REGEX: /^[a-zA-Z0-9 .\-_/()'&]+$/,
  ROZ_FILE_REGEX: /^.+\.[rR][oO][zZ]$/,
  SPL_FILE_REGEX: /^.+\.[sS][pP][lL]$/,
  ROX_FILE_REGEX: /^.+\.[rR][oO][xX]$/,
  MAX_BINARY_FILE_BYTES: 10 * 1024 * 1024, // 10 MB
  MAX_IMAGE_FILE_BYTES: 5 * 1024 * 1024, // 5 MB
  MAX_CHUNKS_BINARY: 25,
  MAX_CHUNKS_IMAGE: 15,
  MAX_FILENAME_LENGTH: 150,
  MAX_ADMIN_NOTE_LENGTH: 300,
  ALLOWED_IMAGE_MIMES: ['image/jpeg', 'image/png', 'image/webp'] as const,
};

export type AllowedImageMime = (typeof VALIDATION.ALLOWED_IMAGE_MIMES)[number];
export type SubmissionStatus = 'pending' | 'completed';
export type FileKind = 'roz' | 'payment_slip' | 'main_spl' | 'rox';

export interface SubmissionRecord {
  id: string;
  schoolCode: string;
  schoolShortName: string;
  teacherUid: string;
  teacherName: string;
  teacherEmail: string;
  status: SubmissionStatus;
  rozFileName: string;
  rozFileSize: number;
  rozChunkCount: number;
  paymentSlipName: string;
  paymentSlipMime: AllowedImageMime;
  paymentSlipSize: number;
  paymentSlipChunkCount: number;
  splFileName?: string;
  splFileSize?: number;
  splChunkCount?: number;
  roxFileName?: string;
  roxFileSize?: number;
  roxChunkCount?: number;
  adminNote?: string;
  processedByUid?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  processedAt?: Timestamp | null;
}

export interface FileChunkDoc {
  fileKind: FileKind;
  chunkIndex: number;
  totalChunks: number;
  data: string;
  uploadedByUid: string;
  createdAt: Timestamp | null;
}
