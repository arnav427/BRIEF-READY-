import fs from 'fs';
import path from 'path';
import { resolveRequestIdentity, type VerifiedFirebaseToken } from './firebaseAuth.ts';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;
    if (!raw.projectId || !raw.apiKey || raw.projectId === 'remixed-project-id') {
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

export interface AccountCascadeSummary {
  projectsDeleted: number;
  subdocsDeleted: number;
  reviewLinksDeleted: number;
  storageFilesDeleted?: number;
  profileDeleted: boolean;
  authUserDeleted: boolean;
}

export interface AccountDeleteStore {
  listUserProjectDocs(params: {
    uid: string;
    idToken: string;
  }): Promise<Array<{ id: string; reviewTokenHashes: string[] }>>;
  deleteReviewLinks(params: { tokenHashes: string[]; idToken: string }): Promise<number>;
  deleteProjectAndSubcollections(params: {
    projectId: string;
    uid: string;
    idToken: string;
  }): Promise<number>;
  deleteUserStorageAvatars?(params: { uid: string; idToken: string }): Promise<number>;
  deleteUserProfileDoc(params: { uid: string; idToken: string }): Promise<boolean>;
  deleteAuthAccount(params: {
    idToken: string;
  }): Promise<{ ok: true } | { ok: false; code: 'REQUIRES_RECENT_LOGIN' | 'AUTH_DELETE_FAILED'; message: string }>;
}

const PROJECT_SUBCOLLECTIONS = [
  'history',
  'conversations',
  'scopeVersions',
  'changeRequests',
] as const;

interface FirestoreRestValue {
  stringValue?: string;
  arrayValue?: {
    values?: Array<{
      mapValue?: {
        fields?: Record<string, FirestoreRestValue>;
      };
    }>;
  };
}

export function createFirestoreRestAccountDeleteStore(): AccountDeleteStore {
  const config = loadFirebaseConfig();

  const getBasePaths = () => {
    if (!config) return null;
    const databaseId = config.firestoreDatabaseId || '(default)';
    const rootDocPrefix = `projects/${config.projectId}/databases/${databaseId}/documents`;
    const firestoreBase = `https://firestore.googleapis.com/v1/${rootDocPrefix}`;
    return { config, databaseId, rootDocPrefix, firestoreBase };
  };

  async function runOwnedQuery(params: {
    parentDocPath: string;
    collectionId: string;
    uid: string;
    idToken: string;
    pageSize?: number;
  }): Promise<Array<{ name: string; fields?: Record<string, FirestoreRestValue> }>> {
    const base = getBasePaths();
    if (!base) return [];
    const url = `https://firestore.googleapis.com/v1/${params.parentDocPath}:runQuery?key=${encodeURIComponent(base.config.apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.idToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: params.collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'ownerUid' },
              op: 'EQUAL',
              value: { stringValue: params.uid },
            },
          },
          limit: params.pageSize ?? 200,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`FIRESTORE_QUERY_FAILED_${res.status}`);
    }
    const rows = (await res.json()) as Array<{
      document?: { name: string; fields?: Record<string, FirestoreRestValue> };
    }>;
    return rows.flatMap((r) => (r.document ? [r.document] : []));
  }

  async function batchDeleteDocumentNames(docNames: string[], idToken: string): Promise<void> {
    const base = getBasePaths();
    if (!base || docNames.length === 0) return;
    const url = `${base.firestoreBase}:batchWrite?key=${encodeURIComponent(base.config.apiKey)}`;
    for (let i = 0; i < docNames.length; i += 400) {
      const chunk = docNames.slice(i, i + 400);
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          writes: chunk.map((name) => ({ delete: name })),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        throw new Error(`FIRESTORE_BATCH_DELETE_FAILED_${res.status}`);
      }
    }
  }

  return {
    async listUserProjectDocs({ uid, idToken }) {
      const base = getBasePaths();
      if (!base) return [];
      const docs = await runOwnedQuery({
        parentDocPath: base.rootDocPrefix,
        collectionId: 'projects',
        uid,
        idToken,
        pageSize: 200,
      });
      return docs.map((d) => {
        const id = d.name.split('/').pop() || '';
        const revArr = d.fields?.reviewRequests?.arrayValue?.values ?? [];
        const reviewTokenHashes = revArr
          .map((item) => item.mapValue?.fields?.tokenHash?.stringValue)
          .filter((h): h is string => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h));
        return { id, reviewTokenHashes };
      });
    },

    async deleteReviewLinks({ tokenHashes, idToken }) {
      const base = getBasePaths();
      if (!base || tokenHashes.length === 0) return 0;
      const validHashes = Array.from(
        new Set(tokenHashes.filter((h) => /^[a-f0-9]{64}$/.test(h)))
      );
      if (validHashes.length === 0) return 0;
      let deleted = 0;
      for (const hash of validHashes) {
        const url = `${base.firestoreBase}/reviewLinks/${encodeURIComponent(hash)}?key=${encodeURIComponent(base.config.apiKey)}`;
        const res = await fetch(url, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${idToken}` },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) deleted += 1;
      }
      return deleted;
    },

    async deleteProjectAndSubcollections({ projectId, uid, idToken }) {
      const base = getBasePaths();
      if (!base) return 0;
      let subdocsDeleted = 0;
      const projectDocPath = `${base.rootDocPrefix}/projects/${encodeURIComponent(projectId)}`;

      for (const subcol of PROJECT_SUBCOLLECTIONS) {
        while (true) {
          const docs = await runOwnedQuery({
            parentDocPath: projectDocPath,
            collectionId: subcol,
            uid,
            idToken,
            pageSize: 200,
          });
          if (docs.length === 0) break;
          await batchDeleteDocumentNames(
            docs.map((d) => d.name),
            idToken
          );
          subdocsDeleted += docs.length;
          if (docs.length < 200) break;
        }
      }

      const projRes = await fetch(
        `${base.firestoreBase}/projects/${encodeURIComponent(projectId)}?key=${encodeURIComponent(base.config.apiKey)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${idToken}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!projRes.ok && projRes.status !== 404) {
        throw new Error(`PROJECT_DELETE_FAILED_${projRes.status}`);
      }
      return subdocsDeleted;
    },

    async deleteUserStorageAvatars({ uid, idToken }) {
      if (!config?.storageBucket) return 0;
      const bucket = encodeURIComponent(config.storageBucket);
      let deleted = 0;
      for (const ext of ['jpg', 'png', 'webp'] as const) {
        const objectPath = encodeURIComponent(`users/${uid}/profile_avatar.${ext}`);
        const url = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${objectPath}`;
        try {
          const res = await fetch(url, {
            method: 'DELETE',
            headers: { Authorization: `Firebase ${idToken}` },
            signal: AbortSignal.timeout(5000),
          });
          if (res.ok || res.status === 204) {
            deleted += 1;
          }
          // 404 (not found) or 403/412 (Storage bucket not provisioned) are safely ignored
        } catch {
          // Best-effort cleanup: never block account deletion if Storage is unavailable
        }
      }
      return deleted;
    },

    async deleteUserProfileDoc({ uid, idToken }) {
      const base = getBasePaths();
      if (!base) return false;
      const res = await fetch(
        `${base.firestoreBase}/users/${encodeURIComponent(uid)}?key=${encodeURIComponent(base.config.apiKey)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${idToken}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (res.status === 404) return false;
      if (!res.ok) {
        throw new Error(`USER_PROFILE_DELETE_FAILED_${res.status}`);
      }
      return true;
    },

    async deleteAuthAccount({ idToken }) {
      if (!config) {
        return {
          ok: false,
          code: 'AUTH_DELETE_FAILED',
          message: 'Firebase project configuration is missing on the server.',
        };
      }
      const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${encodeURIComponent(config.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(8000),
        }
      );
      if (res.ok) {
        return { ok: true };
      }
      const errJson = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      const errMsg = errJson?.error?.message || `HTTP_${res.status}`;
      if (errMsg.includes('CREDENTIAL_TOO_OLD_LOGIN_REQUIRED')) {
        return {
          ok: false,
          code: 'REQUIRES_RECENT_LOGIN',
          message:
            'For security, please sign out and sign back in before deleting your account (auth/requires-recent-login).',
        };
      }
      return {
        ok: false,
        code: 'AUTH_DELETE_FAILED',
        message: 'Could not remove authentication credentials.',
      };
    },
  };
}

export async function handleAccountDeleteRequest(params: {
  authHeader: string | undefined;
  clientIp: string;
  store: AccountDeleteStore;
  verifyToken?: (token: string) => Promise<VerifiedFirebaseToken | null>;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const { authHeader, clientIp, store, verifyToken } = params;

  const identity = await resolveRequestIdentity({
    authHeader,
    clientIp,
    verifyToken,
  });
  if (!identity.ok) {
    return {
      status: identity.status,
      body: {
        ok: false,
        code: identity.code,
        message: identity.message,
        nextStep: identity.nextStep,
      },
    };
  }
  if (!identity.uid) {
    return {
      status: 401,
      body: {
        ok: false,
        code: 'SIGN_IN_REQUIRED',
        message: 'Authentication is required to delete an account.',
        nextStep: 'Sign in with your account and retry.',
      },
    };
  }

  const tokenMatch = authHeader?.trim().match(/^Bearer\s+(.+)$/i);
  const idToken = tokenMatch?.[1] ?? '';

  try {
    let projectsDeleted = 0;
    let subdocsDeleted = 0;
    let reviewLinksDeleted = 0;

    while (true) {
      const batch = await store.listUserProjectDocs({ uid: identity.uid, idToken });
      if (batch.length === 0) break;

      const allHashes = batch.flatMap((p) => p.reviewTokenHashes);
      if (allHashes.length > 0) {
        reviewLinksDeleted += await store.deleteReviewLinks({
          tokenHashes: allHashes,
          idToken,
        });
      }

      for (const proj of batch) {
        subdocsDeleted += await store.deleteProjectAndSubcollections({
          projectId: proj.id,
          uid: identity.uid,
          idToken,
        });
        projectsDeleted += 1;
      }
      if (batch.length < 200) break;
    }

    let storageFilesDeleted: number | undefined;
    if (store.deleteUserStorageAvatars) {
      try {
        storageFilesDeleted = await store.deleteUserStorageAvatars({
          uid: identity.uid,
          idToken,
        });
      } catch {
        storageFilesDeleted = 0;
      }
    }

    const profileDeleted = await store.deleteUserProfileDoc({
      uid: identity.uid,
      idToken,
    });

    const buildCascadeSummary = (authUserDeleted: boolean): AccountCascadeSummary => ({
      projectsDeleted,
      subdocsDeleted,
      reviewLinksDeleted,
      ...(typeof storageFilesDeleted === 'number' ? { storageFilesDeleted } : {}),
      profileDeleted,
      authUserDeleted,
    });

    const authDelete = await store.deleteAuthAccount({ idToken });
    if (!authDelete.ok) {
      return {
        status: authDelete.code === 'REQUIRES_RECENT_LOGIN' ? 401 : 502,
        body: {
          ok: false,
          code: authDelete.code,
          message: authDelete.message,
          cascade: buildCascadeSummary(false),
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        cascade: buildCascadeSummary(true),
      },
    };
  } catch {
    return {
      status: 500,
      body: {
        ok: false,
        code: 'ACCOUNT_DELETE_FAILED',
        message: 'Failed to complete server-side account deletion.',
      },
    };
  }
}
