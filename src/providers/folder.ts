import {
    checkBudget,
    decodeSource,
    ensureSource,
    fingerprint,
    isSource,
    limits,
    type LoadedProject,
    type ProviderProgress,
    safePath,
} from './shared';

export async function loadFolder(
    files: readonly File[],
    signal: AbortSignal,
    progress: ProviderProgress,
): Promise<LoadedProject> {
    signal.throwIfAborted();
    const root = files[0]?.webkitRelativePath.split('/')[0] || 'Local folder';
    const sources: Record<string, string> = Object.create(null);
    const entries: { path: string; file: File }[] = [];
    let totalBytes = 0;
    let skipped = 0;

    progress('structure', 0, files.length);
    for (const file of files) {
        const path = file.webkitRelativePath.split('/').slice(1).join('/') || file.name;

        if (!safePath(path) || !isSource(path)) {
            continue;
        }

        if (file.size > limits.fileBytes) {
            skipped++;
            continue;
        }

        entries.push({ path, file });
        totalBytes += file.size;
        checkBudget(entries.length, totalBytes);
    }

    for (const [index, entry] of entries.entries()) {
        signal.throwIfAborted();
        const text = decodeSource(new Uint8Array(await entry.file.arrayBuffer()));

        if (text === undefined) {
            skipped++;
        } else {
            sources[entry.path] = text;
        }

        progress('download', index + 1, entries.length);
    }

    ensureSource(sources);
    const ordered = Object.keys(sources)
        .sort()
        .map((path) => [path, sources[path]]);
    const sha = await fingerprint(new TextEncoder().encode(JSON.stringify(ordered)).buffer);

    signal.throwIfAborted();

    return { sources, meta: { name: root, branch: 'local', sha, skipped } };
}
