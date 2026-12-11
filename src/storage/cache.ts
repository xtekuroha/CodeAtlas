import type { Analysis } from '../core/types';
import { ANALYZER_VERSION } from '../core/version';
import type { LoadedProject, RepoMeta } from '../providers';

const snapshots = 'snapshots';
const catalogue = 'recent';
const maximumSnapshots = 6;

export interface CachedSnapshot {
    project: LoadedProject;
    analysis: Analysis;
}
export interface RecentProject {
    key: string;
    meta: RepoMeta;
    created: number;
    fileCount: number;
    kind: 'github' | 'zip' | 'folder';
    version: string;
}
export function cacheKey(meta: RepoMeta): string {
    const repository = meta.url?.toLowerCase() ?? 'local:' + meta.name;

    return JSON.stringify([ANALYZER_VERSION, repository, meta.sha]);
}

function openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('codeatlas', 2);
        let blocked = false;

        request.onupgradeneeded = () => {
            const database = request.result;

            if (!database.objectStoreNames.contains(snapshots)) {
                database
                    .createObjectStore(snapshots, { keyPath: 'key' })
                    .createIndex('created', 'created');
            }

            if (!database.objectStoreNames.contains(catalogue)) {
                database.createObjectStore(catalogue, { keyPath: 'key' });
            }
        };

        request.onblocked = () => {
            blocked = true;
            reject(new Error('Close older CodeAtlas tabs to upgrade the cache.'));
        };

        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            if (blocked) {
                request.result.close();

                return;
            }

            resolve(request.result);
        };
    });
}

function readResult<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export async function listRecent(): Promise<RecentProject[]> {
    let database: IDBDatabase | undefined;

    try {
        database = await openDatabase();
        const entries: RecentProject[] = await readResult(
            database.transaction(catalogue).objectStore(catalogue).getAll(),
        );

        return entries
            .filter((entry) => entry.version === ANALYZER_VERSION)
            .sort((first, second) => second.created - first.created);
    } catch {
        return [];
    } finally {
        database?.close();
    }
}

export async function readCache(meta: RepoMeta): Promise<CachedSnapshot | undefined> {
    let database: IDBDatabase | undefined;

    try {
        database = await openDatabase();
        const entry: CachedSnapshot | undefined = await readResult(
            database.transaction(snapshots, 'readonly').objectStore(snapshots).get(cacheKey(meta)),
        );

        if (!entry) {
            return undefined;
        }

        return {
            analysis: entry.analysis,
            project: { ...entry.project, meta: { ...entry.project.meta, branch: meta.branch } },
        };
    } catch {
        return undefined;
    } finally {
        database?.close();
    }
}

export async function writeCache(
    project: LoadedProject,
    analysis: Analysis,
    kind: RecentProject['kind'] = 'github',
): Promise<void> {
    let database: IDBDatabase | undefined;

    try {
        database = await openDatabase();
        const transaction = database.transaction([snapshots, catalogue], 'readwrite');
        const records = transaction.objectStore(snapshots);
        const metadata = transaction.objectStore(catalogue);
        const completion = new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onerror = transaction.onabort = () => reject(transaction.error);
        });
        const entry: RecentProject = {
            key: cacheKey(project.meta),
            created: Date.now(),
            meta: project.meta,
            fileCount: analysis.files.length,
            kind,
            version: ANALYZER_VERSION,
        };

        records.put({ key: entry.key, created: entry.created, project, analysis });
        metadata.put(entry);
        const count = records.count();

        count.onsuccess = () => {
            let excess = count.result - maximumSnapshots;

            if (excess <= 0) {
                return;
            }

            const oldest = records.index('created').openKeyCursor();

            oldest.onsuccess = () => {
                const cursor = oldest.result;

                if (!cursor || excess <= 0) {
                    return;
                }

                records.delete(cursor.primaryKey);
                metadata.delete(cursor.primaryKey);
                excess--;
                if (excess > 0) {
                    cursor.continue();
                }
            };
        };

        await completion;
    } catch {
        /* The current in-memory workspace remains available when the browser denies storage. */
    } finally {
        database?.close();
    }
}
