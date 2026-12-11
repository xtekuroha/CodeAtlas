import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { listBranches, loadGitHub, loadZip } from '../src/providers';
import { extractSources, readArchive } from '../src/providers/archive';
import { limits } from '../src/providers/shared';
import { cacheKey, readCache } from '../src/storage/cache';

const repo = 'https://github.com/acme/relay';
const api = 'https://api.github.com/repos/acme/relay';
const raw = 'https://raw.githubusercontent.com/acme/relay/fixed/';
const signal = () => new AbortController().signal;
const progress = () => {};
const json = (body: unknown, init?: ResponseInit) => Response.json(body, init);
const branch = () =>
    json({ name: 'feature/view', commit: { sha: 'fixed', commit: { tree: { sha: 'root' } } } });
const blob = (path: string, size = 10) => ({
    type: 'blob',
    mode: '100644',
    path,
    sha: 'file',
    size,
});
const tree = (path: string, sha: string) => ({ type: 'tree', mode: '040000', path, sha });

function mockGitHub(handle: (url: string, init?: RequestInit) => Response | Promise<Response>) {
    const fetcher = vi.fn(handle);

    vi.stubGlobal('fetch', fetcher);

    return fetcher;
}

afterEach(() => vi.unstubAllGlobals());

describe('GitHub snapshots', () => {
    it('lists every branch page, with the actual default branch first', async () => {
        mockGitHub((url) => {
            if (url === api) {
                return json({ default_branch: 'trunk' });
            }

            if (url.endsWith('page=1')) {
                return json([{ name: 'alpha' }, { name: 'trunk' }], {
                    headers: { link: '<url>; rel="next"' },
                });
            }

            if (url.endsWith('page=2')) {
                return json([{ name: 'feature/ui' }]);
            }

            throw new Error(url);
        });
        expect(await listBranches(repo + '.git', signal())).toEqual(['trunk', 'alpha', 'feature/ui']);
    });

    it('checks immutable identity before downloading and propagates branch changes on cache hits', async () => {
        const fetcher = mockGitHub((url) => {
            expect(url).toBe(api + '/branches/feature%2Fview');

            return branch();
        });
        const cached = {
            sources: { 'main.ts': 'export {}' },
            meta: { name: 'acme/relay', sha: 'fixed', branch: 'old', skipped: 3 },
        };
        const result = await loadGitHub(repo, 'feature/view', signal(), progress, async (meta) => {
            expect(meta.sha).toBe('fixed');

            return cached;
        });

        expect(result.meta).toMatchObject({ branch: 'feature/view', sha: 'fixed', skipped: 3 });
        expect(result.sources).toEqual(cached.sources);
        expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it('restarts truncated trees by SHA, filters generated files and loads source and JSON data records', async () => {
        const fetcher = mockGitHub((url) => {
            if (url.includes('/branches/')) {
                return branch();
            }

            if (url.endsWith('root?recursive=1')) {
                return json({ truncated: true, tree: [blob('incomplete.js')] });
            }

            if (url.endsWith('/trees/root')) {
                return json({
                    tree: [
                        tree('src', 'sub'),
                        tree('dist', 'ignore'),
                        blob('tsconfig.json'),
                        blob('base.json'),
                        blob('data.json'),
                    ],
                });
            }

            if (url.endsWith('/trees/sub')) {
                return json({
                    tree: [
                        blob('one #.tsx'),
                        blob('too-large.ts', limits.fileBytes + 1),
                        blob('bad.ts'),
                        { ...blob('link.js'), mode: '120000' },
                    ],
                });
            }

            if (url === raw + 'src/one%20%23.tsx') {
                return new Response('export const n = 1');
            }

            if (url === raw + 'src/bad.ts') {
                return new Response(new Uint8Array([0, 1, 2]));
            }

            if (url === raw + 'tsconfig.json') {
                return new Response('{"extends": "./base", /* test */}');
            }

            if (url === raw + 'data.json') {
                return new Response('[1]');
            }

            if (url === raw + 'base.json') {
                return new Response('{}');
            }

            throw new Error(url);
        });
        const events = vi.fn();
        const result = await loadGitHub(repo, 'feature/view', signal(), events);

        expect(result.sources).toEqual({
            'src/one #.tsx': 'export const n = 1',
            'data.json': '[1]',
            'tsconfig.json': '{"extends": "./base", /* test */}',
            'base.json': '{}',
        });
        expect(result.meta.skipped).toBe(2);
        expect(events).toHaveBeenLastCalledWith('download', 5, 5);
        expect(fetcher.mock.calls.every(([url]) => !url.includes('ignore'))).toBe(true);
    });

    it('rejects projects over the file limit before fetching source bodies', async () => {
        const fetcher = mockGitHub((url) =>
            url.includes('/branches/')
                ? branch()
                : json({
                      truncated: false,
                      tree: Array.from({ length: limits.files + 1 }, (_, index) => blob(index + '.ts')),
                  }),
        );

        await expect(loadGitHub(repo, 'test', signal(), progress)).rejects.toThrow('1,500');
        expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it('rejects unsupported hosts without sending a request', async () => {
        const fetcher = mockGitHub(() => json({}));

        await expect(listBranches('https://example.com/acme/repo', signal())).rejects.toThrow(
            'GitHub repository URL',
        );
        expect(fetcher).not.toHaveBeenCalled();
    });

    it('reports rate limits and repositories without branches', async () => {
        mockGitHub(() => new Response('', { status: 429 }));
        await expect(listBranches(repo, signal())).rejects.toThrow('limited');
        mockGitHub((url) => (url === api ? json({ default_branch: 'main' }) : json([])));
        await expect(listBranches(repo, signal())).rejects.toThrow('no branches');
    });

    it('cancels downloads and reports cancellation to the caller', async () => {
        const controller = new AbortController();

        mockGitHub((url, init) => {
            if (url.includes('/branches/')) {
                return branch();
            }

            if (url.includes('/trees/')) {
                return json({ tree: [blob('a.ts')], truncated: false });
            }

            return new Promise((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), {
                    once: true,
                });
                controller.abort();
            });
        });
        await expect(loadGitHub(repo, 'main', controller.signal, progress)).rejects.toMatchObject({
            name: 'AbortError',
        });
    });

    it('distinguishes an empty public repository from a missing branch during import', async () => {
        const branchMissing = () => new Response('', { status: 404 });

        mockGitHub((url) => (url.endsWith('?per_page=1') ? json([]) : branchMissing()));
        await expect(loadGitHub(repo, 'main', signal(), progress)).rejects.toThrow('no commits');
        mockGitHub((url) => (url.endsWith('?per_page=1') ? json([{ name: 'main' }]) : branchMissing()));
        await expect(loadGitHub(repo, 'typo', signal(), progress)).rejects.toThrow(
            'Branch "typo" was not found',
        );
    });
});

describe('offline ZIP provider', () => {
    it('loads referenced project config files with custom local names', () => {
        const zip = zipSync({
            'tsconfig.json': strToU8('{"references":[{"path":"cfg/client.json"}]}'),
            'cfg/client.json': strToU8('{"extends":"./base"}'),
            'cfg/base.json': strToU8('{}'),
            'app.ts': strToU8('export {}'),
        });

        expect(Object.keys(extractSources(zip, 'fixture', progress).sources).sort()).toEqual([
            'app.ts',
            'cfg/base.json',
            'cfg/client.json',
            'tsconfig.json',
        ]);
    });
    it('strips a project wrapper, preserves paths, follows config extends, and detects binary and large files', () => {
        const archive = zipSync({
            'project-main/src/app.tsx': strToU8('export default 1'),
            'project-main/tsconfig.json': strToU8('{"extends":["./cfg/base"],}'),
            'project-main/cfg/base.json': strToU8('{}'),
            'project-main/node_modules/x/index.js': strToU8('skip'),
            'project-main/out/index.js': strToU8('skip'),
            'project-main/src/image.ts': new Uint8Array([0, 128]),
            'project-main/src/big.ts': new Uint8Array(limits.fileBytes + 1),
            'project-main/data.json': strToU8('["unused"]'),
        });

        expect(extractSources(archive, 'renamed', progress)).toEqual({
            skipped: 2,
            sources: {
                'src/app.tsx': 'export default 1',
                'data.json': '["unused"]',
                'tsconfig.json': '{"extends":["./cfg/base"],}',
                'cfg/base.json': '{}',
            },
        });
    });

    it('keeps unwrapped src paths and normalizes Windows separators', () => {
        const archive = zipSync({ './src\\app.mjs': strToU8('') });

        expect(extractSources(archive, 'files', progress).sources).toEqual({ 'src/app.mjs': '' });
    });

    it('preserves ambiguous top-level directory names instead of guessing an archive wrapper', () => {
        const archive = zipSync({ 'tools/run.cts': strToU8('export {}') });

        expect(Object.keys(extractSources(archive, 'example', progress).sources)).toEqual([
            'tools/run.cts',
        ]);
    });

    it('rejects parent paths, corrupt ZIPs, unsupported-language-only archives, and pre-aborted reads', async () => {
        const traversal = zipSync({ 'ok.js': strToU8(''), '../escape.ts': strToU8('') });

        expect(() => extractSources(traversal, 'x', progress)).toThrow('unsafe');
        expect(() => extractSources(new Uint8Array([1, 2]), 'x', progress)).toThrow();
        expect(() =>
            extractSources(zipSync({ 'image.png': new Uint8Array([0, 2]) }), 'x', progress),
        ).toThrow('No supported');
        await expect(
            loadZip(new File([], 'x.zip'), AbortSignal.abort(), progress),
        ).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('derives immutable local identities from the archive bytes without network access', async () => {
        const bytes = zipSync({ 'index.js': strToU8('const x = 1;') });
        const file = new File([new Uint8Array(bytes).buffer], 'app.zip');
        const fetcher = mockGitHub(() => {
            throw new Error('network');
        });
        const firstRead = await readArchive(file, progress);
        const secondRead = await readArchive(file, progress);

        expect(firstRead.meta).toEqual(secondRead.meta);
        expect(firstRead.meta.sha).toMatch(/^[a-f0-9]{64}$/);
        expect(firstRead.meta).toMatchObject({ name: 'app', branch: 'local' });
        expect(fetcher).not.toHaveBeenCalled();
    });
});

it('keys cache by immutable repository identity and version across branches', () => {
    const metadata = { name: 'acme/relay', url: repo, branch: 'main', sha: 'abc' };

    expect(cacheKey(metadata)).toEqual(cacheKey({ ...metadata, branch: 'feature' }));
    expect(cacheKey(metadata)).not.toEqual(cacheKey({ ...metadata, sha: 'def' }));
    expect(cacheKey(metadata)).not.toEqual(
        cacheKey({ ...metadata, url: 'https://github.com/other/relay' }),
    );
});

it('reads metadata cached commit under the requested branch without mutating its stored metadata', async () => {
    const stored = { name: 'acme/relay', url: repo, branch: 'trunk', sha: '123', skipped: 2 };
    const entry = {
        project: { meta: stored, sources: { 'metadata.ts': '' } },
        analysis: { totalLines: 0 },
    };

    function successfulRequest<T>(result: T) {
        const request = { result, onsuccess: null as (() => void) | null };

        queueMicrotask(() => request.onsuccess?.());

        return request;
    }

    const get = vi.fn(() => successfulRequest(entry));
    const close = vi.fn();

    vi.stubGlobal('indexedDB', {
        open: () =>
            successfulRequest({
                transaction: () => ({ objectStore: () => ({ get }) }),
                close,
            }),
    });
    const requested = { ...stored, branch: 'release' };
    const hit = await readCache(requested);

    expect(get).toHaveBeenCalledWith(cacheKey(requested));
    expect(hit?.project.meta).toEqual(requested);
    expect(entry.project.meta.branch).toBe('trunk');
    expect(close).toHaveBeenCalledOnce();
});
