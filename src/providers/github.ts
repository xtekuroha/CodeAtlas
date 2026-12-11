import {
    checkBudget,
    decodeSource,
    ensureSource,
    ignoredPath,
    isSource,
    limits,
    type LoadedProject,
    type ProviderProgress,
    type RepoMeta,
    safePath,
} from './shared';

interface TreeEntry {
    path: string;
    type: string;
    sha: string;
    size?: number;
    mode: string;
}
interface GitTree {
    tree: TreeEntry[];
    truncated: boolean;
}
interface Branch {
    name: string;
    commit: { sha: string; commit: { tree: { sha: string } } };
}
class GitHubNotFound extends Error {}

function repository(input: string) {
    const value = input.trim();
    const url = new URL(
        value.includes('://')
            ? value
            : 'https://' + (value.startsWith('github.com/') ? value : 'github.com/' + value),
    );
    const match = /^\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url.pathname);

    if (
        url.protocol !== 'https:' ||
        url.host !== 'github.com' ||
        url.username ||
        url.password ||
        !match ||
        match.slice(1).some((part) => part === '.' || part === '..')
    ) {
        throw new Error(
            'Enter a public GitHub repository URL, such as https://github.com/owner/project.',
        );
    }

    const name = match[1] + '/' + match[2];

    return { name, api: 'https://api.github.com/repos/' + name, web: 'https://github.com/' + name };
}

async function request(url: string, signal: AbortSignal): Promise<Response> {
    signal.throwIfAborted();
    let response: Response;

    try {
        response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch (error) {
        signal.throwIfAborted();
        throw new Error('Could not reach GitHub. Check your connection or open a local ZIP.', {
            cause: error,
        });
    }

    if (response.ok) {
        return response;
    }

    if (response.status === 403 || response.status === 429) {
        const reset = Number(response.headers.get('x-ratelimit-reset'));
        const again =
            reset > 0 ? ' Retry after ' + new Date(reset * 1000).toLocaleTimeString() + '.' : '';

        throw new Error(
            'GitHub limited or denied this request.' + again + ' You can also import a local ZIP.',
        );
    }

    if (response.status === 404) {
        throw new GitHubNotFound(
            'Repository, branch or source not found. Check the URL and confirm that the repository is public.',
        );
    }

    if (response.status === 409) {
        throw new Error('This repository has no commits to analyze.');
    }

    throw new Error('GitHub returned HTTP ' + response.status + '. Try again or open a local ZIP.');
}

async function json<T>(url: string, signal: AbortSignal): Promise<T> {
    return (await request(url, signal)).json() as Promise<T>;
}

export async function listBranches(url: string, signal: AbortSignal): Promise<string[]> {
    const repo = repository(url);
    const info = await json<{ default_branch: string }>(repo.api, signal);
    const names = new Set<string>();

    for (let page = 1; ; page++) {
        const response = await request(repo.api + '/branches?per_page=100&page=' + page, signal);
        const branches = (await response.json()) as { name: string }[];

        for (const branch of branches) {
            names.add(branch.name);
        }

        if (!response.headers.get('link')?.includes('rel="next"')) {
            break;
        }
    }

    if (!names.size) {
        throw new Error('This repository has no branches or commits to analyze.');
    }

    return [info.default_branch, ...[...names].filter((name) => name !== info.default_branch)];
}

async function getFiles(api: string, tree: string, signal: AbortSignal, progress: ProviderProgress) {
    const treeUrl = api + '/git/trees/';
    const result = await json<GitTree>(treeUrl + tree + '?recursive=1', signal);
    const files = new Map<string, number>();

    function record(entry: TreeEntry, path: string) {
        if (
            entry.type === 'blob' &&
            (entry.mode === '100644' || entry.mode === '100755') &&
            safePath(path) &&
            !ignoredPath(path) &&
            isSource(path)
        ) {
            files.set(path, entry.size ?? 0);
        }
    }

    if (!result.truncated) {
        for (const item of result.tree) {
            record(item, item.path);
        }

        return files;
    }

    // A truncated recursive response is incomplete. Walk the immutable subtree SHAs instead.
    const pending = [{ prefix: '', sha: tree }];

    for (let i = 0; i < pending.length; i++) {
        const dir = pending[i]!;
        const listing = await json<GitTree>(treeUrl + dir.sha, signal);

        if (listing.truncated) {
            throw new Error('GitHub truncated a single directory. Import a local ZIP instead.');
        }

        for (const entry of listing.tree) {
            const path = dir.prefix + entry.path;
            const checkBuildDatabase =
                entry.type === 'tree' && entry.path === 'build' && !ignoredPath(dir.prefix);

            if (!safePath(path) || (ignoredPath(path) && !checkBuildDatabase)) {
                continue;
            }

            if (entry.type === 'tree') {
                pending.push({ prefix: path + '/', sha: entry.sha });
            } else {
                record(entry, path);
            }
        }

        progress('structure', i + 1, pending.length);
    }

    return files;
}

async function boundedBody(response: Response, maxBytes: number): Promise<Uint8Array | undefined> {
    const reader = response.body?.getReader();

    if (!reader) {
        throw new Error('GitHub returned an unreadable source file.');
    }

    const chunks: Uint8Array[] = [];
    let length = 0;

    try {
        for (;;) {
            const { value, done } = await reader.read();

            if (done) {
                break;
            }

            length += value.byteLength;
            if (length > maxBytes) {
                await reader.cancel();

                return undefined;
            }

            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }

    const bytes = new Uint8Array(length);
    let offset = 0;

    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
    }

    return bytes;
}

export async function loadGitHub(
    url: string,
    branch: string,
    signal: AbortSignal,
    progress: ProviderProgress,
    fromCache?: (meta: RepoMeta) => Promise<LoadedProject | undefined>,
): Promise<LoadedProject> {
    const repo = repository(url);

    progress('structure', 0, 0);
    const ref = branch || (await json<{ default_branch: string }>(repo.api, signal)).default_branch;
    let head: Branch;

    try {
        head = await json<Branch>(repo.api + '/branches/' + encodeURIComponent(ref), signal);
    } catch (error) {
        if (error instanceof GitHubNotFound) {
            const branches = await json<{ name: string }[]>(repo.api + '/branches?per_page=1', signal);

            if (!branches.length) {
                throw new Error('This repository has no commits to analyze.', { cause: error });
            }

            throw new Error(
                'Branch "' + ref + '" was not found. List the available branches and choose one.',
                { cause: error },
            );
        }

        throw error;
    }

    const meta: RepoMeta = {
        name: repo.name,
        branch: ref,
        sha: head.commit.sha,
        url: repo.web,
        skipped: 0,
    };
    const cached = await fromCache?.(meta);

    signal.throwIfAborted();
    if (cached) {
        return { ...cached, meta: { ...cached.meta, ...meta, skipped: cached.meta.skipped ?? 0 } };
    }

    const files = await getFiles(repo.api, head.commit.commit.tree.sha, signal, progress);
    const sources: Record<string, string> = Object.create(null);
    const pending: string[] = [];
    let expectedBytes = 0;
    let done = 0;

    for (const [path, size] of files) {
        if (size > limits.fileBytes) {
            meta.skipped!++;
            continue;
        }

        pending.push(path);
        expectedBytes += size;
        checkBudget(pending.length, expectedBytes);
    }

    progress('download', 0, pending.length);
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);

    signal.addEventListener('abort', abort, { once: true });
    try {
        signal.throwIfAborted();
        let actualBytes = 0;

        let next = 0;

        async function download() {
            while (next < pending.length) {
                controller.signal.throwIfAborted();
                const path = pending[next++]!;
                const encodedPath = path.split('/').map(encodeURIComponent).join('/');
                const rawUrl =
                    'https://raw.githubusercontent.com/' +
                    repo.name +
                    '/' +
                    meta.sha +
                    '/' +
                    encodedPath;
                const data = await boundedBody(
                    await request(rawUrl, controller.signal),
                    limits.fileBytes,
                );
                const source = data && decodeSource(data);

                if (source !== undefined) {
                    actualBytes += data!.byteLength;
                    checkBudget(pending.length, actualBytes);
                    sources[path] = source;
                } else {
                    meta.skipped!++;
                }

                progress('download', ++done, pending.length);
            }
        }

        await Promise.all(Array.from({ length: Math.min(limits.parallel, pending.length) }, download));
    } finally {
        controller.abort();
        signal.removeEventListener('abort', abort);
    }

    ensureSource(sources);

    return { meta, sources };
}
