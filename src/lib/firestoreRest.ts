import firebaseConfig from '../../firebase-applet-config.json';
import { auth, handleFirestoreError, OperationType } from '../firebase';

const DATABASE_PATH = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}`;
const DOCUMENTS_ROOT = `${DATABASE_PATH}/documents`;
const REST_BASE_URL = `https://firestore.googleapis.com/v1/${DOCUMENTS_ROOT}`;
const COMMIT_URL = `${REST_BASE_URL}:commit`;

const REST_TIMEOUT_MS = 30_000;

export type RestFieldValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null };

export interface RestFieldTransform {
  fieldPath: string;
  setToServerValue: 'REQUEST_TIME';
}

export interface RestWrite {
  update?: {
    name: string;
    fields: Record<string, RestFieldValue>;
  };
  updateMask?: {
    fieldPaths: string[];
  };
  updateTransforms?: RestFieldTransform[];
  currentDocument?: {
    exists: boolean;
  };
  delete?: string;
}

export interface RestDocumentResponse {
  name: string;
  fields?: Record<string, RestFieldValue>;
}

interface FirestoreRestErrorBody {
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

export function buildDocumentName(relativePath: string): string {
  return `${DOCUMENTS_ROOT}/${relativePath}`;
}

export function strVal(value: string): RestFieldValue {
  return { stringValue: value };
}

export function intVal(value: number): RestFieldValue {
  return { integerValue: String(Math.trunc(value)) };
}

async function getAuthToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in again.');
  }
  return user.getIdToken();
}

async function parseRestError(
  response: Response,
  operationType: OperationType,
  path: string,
): Promise<never> {
  let bodyText = '';
  let parsed: FirestoreRestErrorBody | null = null;
  try {
    bodyText = await response.text();
    parsed = JSON.parse(bodyText) as FirestoreRestErrorBody;
  } catch {
    // Non-JSON response
  }

  const status = parsed?.error?.status ?? `HTTP_${response.status}`;
  const serverMessage = parsed?.error?.message ?? (bodyText.slice(0, 240) || response.statusText);

  if (response.status === 429 || status === 'RESOURCE_EXHAUSTED') {
    throw new Error(
      `Firebase quota limit reached (${status}): ${serverMessage}. On the Firebase Spark free tier, daily Firestore writes/reads reset at midnight Pacific Time, or upgrading to the Blaze plan removes the free daily cap.`,
    );
  }

  if (response.status === 403 || status === 'PERMISSION_DENIED') {
    handleFirestoreError(new Error(`${status}: ${serverMessage}`), operationType, path);
  }

  if (response.status === 413) {
    throw new Error(
      'File chunk exceeded the maximum Firestore document size (1 MB limit). Please try a smaller file.',
    );
  }

  throw new Error(`Firebase error (${response.status} ${status}): ${serverMessage}`);
}

async function fetchWithAbort(
  url: string,
  init: RequestInit,
  actionLabel: string,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(
        `Request timed out while ${actionLabel}. Please check your internet connection and try again.`,
      );
    }
    throw new Error(
      `Network error while ${actionLabel}: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export async function restCommitWrites(
  writes: RestWrite[],
  operationType: OperationType,
  path: string,
  actionLabel: string,
): Promise<void> {
  if (writes.length === 0) return;
  const token = await getAuthToken();
  const response = await fetchWithAbort(
    COMMIT_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    },
    actionLabel,
  );

  if (!response.ok) {
    await parseRestError(response, operationType, path);
  }
}

export async function restGetDocument(
  relativePath: string,
  actionLabel: string,
): Promise<RestDocumentResponse | null> {
  const token = await getAuthToken();
  const encodedPath = relativePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  const response = await fetchWithAbort(
    `${REST_BASE_URL}/${encodedPath}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    actionLabel,
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    await parseRestError(response, OperationType.GET, relativePath);
  }

  return (await response.json()) as RestDocumentResponse;
}
