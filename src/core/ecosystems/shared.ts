import type { Node } from 'web-tree-sitter';

import { directory, joinPath } from '../paths';
import type { Extraction, ModuleSite, Resolution, ResolveContext } from '../plugin';

export function namedChildren(node: Node): Node[] {
    return node.namedChildren.filter((child): child is Node => child !== null);
}

export function childOfType(node: Node, ...types: string[]): Node | undefined {
    return namedChildren(node).find((child) => types.includes(child.type));
}

export function ancestors(node: Node): Node[] {
    const parents: Node[] = [];
    let parent = node.parent;

    while (parent) {
        parents.push(parent);
        parent = parent.parent;
    }

    return parents;
}

export function literal(text: string): string | undefined {
    const quote = text[0];

    if (text.length < 2 || (quote !== '"' && quote !== "'") || text.at(-1) !== quote) {
        return undefined;
    }

    const content = text.slice(1, -1);

    // Escapes are grammar-specific. Conservatively leave them unresolved.
    if (content.includes('\\') || content.includes(quote) || content.includes('\n')) {
        return undefined;
    }

    return content;
}

export function cached<T>(context: ResolveContext, key: string, produce: () => T): T {
    if (!context.cache.has(key)) {
        context.cache.set(key, produce());
    }

    return context.cache.get(key) as T;
}

export function nearest(
    filePath: string,
    context: ResolveContext,
    names: readonly string[],
): string | undefined {
    let folder = directory(filePath);

    for (;;) {
        for (const name of names) {
            const candidate = joinPath(folder, name);

            if (candidate !== undefined && Object.hasOwn(context.sources, candidate)) {
                return candidate;
            }
        }

        if (!folder) {
            return undefined;
        }

        folder = directory(folder);
    }
}

export function reason(
    site: ModuleSite,
    status: Resolution['status'],
    resolution: string,
    targetKind: Resolution['targetKind'] = 'module',
): Resolution {
    return { status, to: site.specifier, targetKind, resolution };
}

export function fileTarget(site: ModuleSite, candidates: string[], resolution: string): Resolution {
    const paths = [...new Set(candidates)].sort();

    if (paths.length === 0) {
        return reason(site, 'unresolved', resolution, 'file');
    }

    if (paths.length > 1) {
        return { ...reason(site, 'ambiguous', resolution, 'file'), candidates: paths };
    }

    return { status: 'internal', to: paths[0], targetKind: 'file', resolution };
}

export function localFile(
    site: ModuleSite,
    context: ResolveContext,
    base: string,
    relative: string,
    resolution: string,
): Resolution {
    const target = joinPath(base, relative);
    const candidates = target !== undefined && context.files.has(target) ? [target] : [];

    return fileTarget(site, candidates, resolution);
}

export function append(map: Map<string, string[]>, key: string, path: string): void {
    const paths = map.get(key);

    if (paths) {
        if (!paths.includes(path)) {
            paths.push(path);
        }
    } else {
        map.set(key, [path]);
    }
}

export function declarationIndex(
    context: ResolveContext,
    key: string,
    include: (language: string) => boolean,
): Map<string, string[]> {
    return cached(context, key, () => {
        const index = new Map<string, string[]>();

        for (const [filePath, result] of context.files) {
            if (!include(context.languageByPath.get(filePath) ?? '')) {
                continue;
            }

            for (const symbol of result.declarations ?? []) {
                append(index, symbol, filePath);
            }
        }

        return index;
    });
}

export function exportedNames(extraction: Extraction): void {
    extraction.exports = [...new Set(extraction.exports)].sort();
    extraction.declarations = [...new Set(extraction.declarations)].sort();
}
