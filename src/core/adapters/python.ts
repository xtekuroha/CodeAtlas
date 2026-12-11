import type { Node } from 'web-tree-sitter';

import { directory, joinPath } from '../paths';
import type {
    Extraction,
    LanguageAdapter,
    ModuleSite,
    ParseContext,
    Resolution,
    ResolveContext,
} from '../plugin';
import { descendants, moduleSite } from '../syntax';

const importTypes = new Set(['import_statement', 'import_from_statement']);

function moduleName(node: Node): string {
    return node.type === 'aliased_import' ? (node.childForFieldName('name')?.text ?? '') : node.text;
}

function extract({ root }: ParseContext): Extraction {
    const sites: ModuleSite[] = [];
    const declarations: string[] = [];

    for (const statement of descendants(root, importTypes)) {
        if (statement.hasError) {
            continue;
        }

        const names = statement
            .childrenForFieldName('name')
            .filter((name): name is Node => name !== null);
        const base = statement.childForFieldName('module_name')?.text;

        if (statement.parent?.type === 'module') {
            for (const name of names) {
                const alias = name.childForFieldName('alias')?.text;

                declarations.push(alias ?? moduleName(name).split('.')[0]);
            }
        }

        if (base === undefined) {
            for (const name of names) {
                sites.push(moduleSite(statement, moduleName(name), 'import'));
            }
        } else if (names.length === 0) {
            sites.push(moduleSite(statement, base, 'from'));
        } else {
            for (const name of names) {
                const site = moduleSite(statement, base, 'from');

                site.data = { member: moduleName(name) };
                sites.push(site);
            }
        }
    }

    for (const topLevel of root.namedChildren) {
        if (!topLevel) {
            continue;
        }

        const statement =
            topLevel.type === 'decorated_definition'
                ? topLevel.childForFieldName('definition')
                : topLevel;

        if (statement?.type === 'function_definition' || statement?.type === 'class_definition') {
            const name = statement.childForFieldName('name')?.text;

            if (name) {
                declarations.push(name);
            }
        } else if (statement?.type === 'expression_statement') {
            const left = statement.firstNamedChild?.childForFieldName('left');

            if (left?.type === 'identifier') {
                declarations.push(left.text);
            }
        }
    }

    return { sites, declarations, exports: declarations.filter((name) => !name.startsWith('_')) };
}

function moduleFile(stem: string, context: ResolveContext): string | undefined {
    const base = stem ? stem + '/' : '';
    const candidates = [base + '__init__.py', stem + '.py', base + '__init__.pyi', stem + '.pyi'];

    return candidates.find((candidate) => context.languageByPath.get(candidate) === 'Python');
}

function rootsFor(context: ResolveContext): string[] {
    const roots = new Set(['', 'src']);
    let current = directory(context.path);

    while (current && context.files.has(current + '/__init__.py')) {
        current = directory(current);
        roots.add(current);
        // Only the directory above the top-level regular package is an import root.
        if (current && context.files.has(current + '/__init__.py')) {
            roots.delete(current);
        }
    }

    return [...roots];
}

function packageIndex(context: ResolveContext): Map<string, string[]> {
    const cached = context.cache.get('python:directories') as Map<string, string[]> | undefined;

    if (cached) {
        return cached;
    }

    const directories = new Map<string, string[]>();

    for (const [path, language] of context.languageByPath) {
        if (language !== 'Python') {
            continue;
        }

        const folder = directory(path);
        const directFiles = directories.get(folder) ?? [];

        directFiles.push(path);
        directories.set(folder, directFiles);
        let parent = directory(folder);

        while (parent && !directories.has(parent)) {
            directories.set(parent, []);
            parent = directory(parent);
        }
    }

    context.cache.set('python:directories', directories);

    return directories;
}

function resolve(site: ModuleSite, context: ResolveContext): Resolution {
    const specifier = site.specifier;
    const prefix = /^\.+/.exec(specifier)?.[0] ?? '';
    const name = specifier.slice(prefix.length).replaceAll('.', '/');
    const unresolved: Resolution = {
        status: 'unresolved',
        to: specifier,
        targetKind: 'module',
        resolution: 'Python module lookup',
    };
    let roots = rootsFor(context);

    if (prefix) {
        let current = directory(context.path);

        for (let depth = 1; depth < prefix.length; depth++) {
            current = directory(current);
        }

        if (!current) {
            return unresolved;
        }

        roots = [current];
    }

    const targets = new Set<string>();
    const namespaces = new Map<string, string[]>();

    for (const root of roots) {
        const stem = joinPath(root, name);

        if (stem === undefined) {
            continue;
        }

        const base = moduleFile(stem, context);
        const member = site.data?.member;
        const packageBase = base === undefined || /\/__init__\.pyi?$/.test(base);
        const child = member && packageBase ? moduleFile(stem + '/' + member, context) : undefined;

        if (child) {
            targets.add(child);

            if (base && context.files.get(base)?.declarations?.includes(member!)) {
                targets.add(base);
            }
        } else if (base) {
            targets.add(base);
        } else {
            const members = packageIndex(context).get(stem) ?? [];

            if (members.length > 0) {
                namespaces.set(stem, members);
            }
        }
    }

    if (targets.size === 1 && namespaces.size === 0) {
        return {
            status: 'internal',
            to: [...targets][0],
            targetKind: 'file',
            resolution: 'Python module or package initializer',
        };
    }

    if (targets.size === 0 && namespaces.size === 1) {
        const [target, members] = [...namespaces][0];

        return {
            status: 'internal',
            to: target,
            targetKind: 'package',
            members,
            resolution: 'Python namespace package',
        };
    }

    if (targets.size + namespaces.size > 1) {
        return {
            ...unresolved,
            status: 'ambiguous',
            candidates: [...targets, ...[...namespaces.values()].flat()].sort(),
            resolution: 'Multiple in-repository Python targets',
        };
    }

    const first = name.split('/')[0];
    const localParent = roots.some((root) =>
        packageIndex(context).has((root ? root + '/' : '') + first),
    );

    if (prefix || localParent) {
        return unresolved;
    }

    return {
        status: 'external',
        to: specifier,
        targetKind: 'module',
        resolution: 'Absolute Python module outside indexed roots',
    };
}

export const pythonAdapter: LanguageAdapter = { id: 'Python', extract, resolve };
