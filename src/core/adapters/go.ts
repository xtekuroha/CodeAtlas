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

function extract({ root }: ParseContext): Extraction {
    const sites: ModuleSite[] = [];
    const declarations: string[] = [];
    const imports = descendants(root, new Set(['import_spec']));

    for (const statement of imports) {
        const literal = statement.childForFieldName('path');

        if (literal && !statement.hasError) {
            sites.push(moduleSite(statement, literal.text.slice(1, -1), 'import'));
        }
    }

    const groups = new Set(['const_declaration', 'type_declaration', 'var_declaration']);
    const definitions = new Set(['type_spec', 'type_alias', 'const_spec', 'var_spec']);

    for (const statement of root.namedChildren) {
        if (statement?.type === 'function_declaration' || statement?.type === 'method_declaration') {
            const name = statement.childForFieldName('name')?.text;

            if (name) {
                declarations.push(name);
            }
        } else if (statement && groups.has(statement.type)) {
            for (const declaration of descendants(statement, definitions)) {
                for (const name of declaration.childrenForFieldName('name')) {
                    if (name) {
                        declarations.push(name.text);
                    }
                }
            }
        }
    }

    const clause = root.namedChildren.find((node) => node?.type === 'package_clause');

    return {
        sites,
        declarations,
        namespace: clause?.firstNamedChild?.text,
        exports: declarations.filter((name) => /^\p{Lu}/u.test(name)),
    };
}

interface GoIndex {
    modules: Map<string, string>;
    packages: Map<string, string[]>;
    workspaces: Map<string, string[]>;
}

function goIndex(context: ResolveContext): GoIndex {
    const cached = context.cache.get('go:index') as GoIndex | undefined;

    if (cached) {
        return cached;
    }

    const index: GoIndex = { modules: new Map(), packages: new Map(), workspaces: new Map() };

    for (const [path, source] of Object.entries(context.sources)) {
        if (path === 'go.mod' || path.endsWith('/go.mod')) {
            const module = /^\s*module\s+(?:"([^"]+)"|([^\s/][^\s]*))/m.exec(source);

            if (module) {
                index.modules.set(directory(path), module[1] ?? module[2]);
            }
        } else if (path === 'go.work' || path.endsWith('/go.work')) {
            const roots: string[] = [];
            let block = false;

            for (const line of source.split(/\r?\n/)) {
                const value = line.replace(/\/\/.*$/, '').trim();

                if (/^use\s*\($/.test(value)) {
                    block = true;
                } else if (value === ')') {
                    block = false;
                } else if (block || value.startsWith('use ')) {
                    const relative = value.replace(/^use\s+/, '').replace(/^"(.*)"$/, '$1');
                    const root = joinPath(directory(path), relative);

                    if (root !== undefined && relative) {
                        roots.push(root);
                    }
                }
            }

            index.workspaces.set(directory(path), roots);
        }
    }

    for (const [path, language] of context.languageByPath) {
        if (language === 'Go' && !path.endsWith('_test.go')) {
            const root = directory(path);
            const members = index.packages.get(root) ?? [];

            members.push(path);
            index.packages.set(root, members);
        }
    }

    context.cache.set('go:index', index);

    return index;
}

function nearest(path: string, roots: Map<string, unknown>): string | undefined {
    let candidate = directory(path);

    while (!roots.has(candidate)) {
        if (candidate === '') {
            return undefined;
        }

        candidate = directory(candidate);
    }

    return candidate;
}

function resolve(site: ModuleSite, context: ResolveContext): Resolution {
    const index = goIndex(context);
    const current = nearest(context.path, index.modules);
    const workspace = nearest(context.path, index.workspaces);
    const roots = new Set<string>();

    if (current !== undefined) {
        roots.add(current);
    }

    if (
        workspace !== undefined &&
        (current === undefined || index.workspaces.get(workspace)?.includes(current))
    ) {
        for (const root of index.workspaces.get(workspace) ?? []) {
            roots.add(root);
        }
    }

    const matches = [...roots].filter((root) => {
        const name = index.modules.get(root);

        return name && (site.specifier === name || site.specifier.startsWith(name + '/'));
    });
    const target: Resolution = {
        status: 'external',
        to: site.specifier,
        targetKind: 'package',
        resolution: 'Package outside active Go modules',
    };

    if (matches.length === 0) {
        return target;
    }

    matches.sort((left, right) => index.modules.get(right)!.length - index.modules.get(left)!.length);
    const longest = index.modules.get(matches[0])!;
    const candidates = matches.filter((root) => index.modules.get(root) === longest);
    const members = candidates.flatMap((root) => {
        const path = joinPath(root, site.specifier.slice(longest.length).replace(/^\//, ''));

        if (path === undefined) {
            return [];
        }

        return (index.packages.get(path) ?? []).filter(
            (member) => nearest(member, index.modules) === root,
        );
    });
    const packages = new Set(members.map((path) => context.files.get(path)?.namespace));

    if (candidates.length > 1 || packages.size > 1) {
        return {
            ...target,
            status: 'ambiguous',
            candidates: members,
            resolution: 'Multiple Go packages or workspace module roots',
        };
    }

    if (members.length === 0) {
        return {
            ...target,
            status: 'unresolved',
            resolution: 'Directory missing from indexed Go module',
        };
    }

    return {
        ...target,
        status: 'internal',
        members,
        resolution: 'go.mod package directory (production files)',
    };
}

export const goAdapter: LanguageAdapter = { id: 'Go', extract, resolve };
