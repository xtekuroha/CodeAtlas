export function directory(path: string): string {
    const slash = path.lastIndexOf('/');

    return slash === -1 ? '' : path.slice(0, slash);
}

/** Repository-rooted POSIX paths only. A traversal above the root cannot match a file. */
export function joinPath(base: string, suffix: string): string | undefined {
    if (suffix.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(suffix)) {
        return undefined;
    }

    const parts: string[] = [];

    for (const part of (base ? base + '/' + suffix : suffix).split('/')) {
        if (!part || part === '.') {
            continue;
        }

        if (part === '..') {
            if (!parts.length) {
                return undefined;
            }

            parts.pop();
        } else {
            parts.push(part);
        }
    }

    return parts.join('/');
}

const ignored = new Set([
    'node_modules',
    '.git',
    '.hg',
    '.svn',
    'dist',
    'build',
    'coverage',
    '.next',
    '.nuxt',
    '.turbo',
    '.cache',
    '.vite',
    '.output',
    '.svelte-kit',
    '.yarn',
    'out',
    'vendor',
    'bower_components',
    '__MACOSX',
]);

export function relevant(path: string): boolean {
    return !path.split('/').some((part) => ignored.has(part)) && !/\.min\.[cm]?js$/i.test(path);
}
