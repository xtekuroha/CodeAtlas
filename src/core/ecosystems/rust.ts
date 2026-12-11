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
import { fields, manifest, records } from './manifests';
import {
    ancestors,
    append,
    cached,
    childOfType,
    fileTarget,
    literal,
    namedChildren,
    nearest,
    reason,
} from './shared';

const items = new Set([
    'mod_item',
    'struct_item',
    'trait_item',
    'type_item',
    'enum_item',
    'function_item',
    'union_item',
    'const_item',
    'static_item',
]);
const identifierPath = /^(?:::)?(?:[A-Za-z_]\w*::)*(?:[A-Za-z_]\w*|\*)$/;

function expandUse(node: Node, prefix: string, paths: string[]): void {
    if (node.type === 'use_list') {
        for (const child of namedChildren(node)) {
            expandUse(child, prefix, paths);
        }
    } else if (node.type === 'scoped_use_list') {
        const owner = node.childForFieldName('path');
        const list = node.childForFieldName('list');

        if (owner && list) {
            expandUse(list, prefix + owner.text + '::', paths);
        }
    } else if (node.type === 'use_as_clause') {
        const original = node.childForFieldName('path');

        if (original) {
            expandUse(original, prefix, paths);
        }
    } else {
        const path = prefix && node.type === 'self' ? prefix.slice(0, -2) : prefix + node.text;

        if (identifierPath.test(path)) {
            paths.push(path);
        }
    }
}

function attributes(node: Node): Map<string, string> {
    const values = new Map<string, string>();
    let sibling = node.previousNamedSibling;

    while (sibling && ['attribute_item', 'line_comment', 'block_comment'].includes(sibling.type)) {
        const attribute = childOfType(sibling, 'attribute');
        const name = attribute?.namedChild(0)?.text;

        if (attribute && name) {
            values.set(name, attribute.childForFieldName('value')?.text ?? '');
        }

        sibling = sibling.previousNamedSibling;
    }

    return values;
}

function extract({ root }: ParseContext): Extraction {
    const result: Extraction = { exports: [], declarations: [], sites: [] };
    const types = new Set([...items, 'use_declaration']);

    for (const node of descendants(root, types)) {
        const parents = ancestors(node);
        const ownerModules = parents.filter((parent) => parent.type === 'mod_item').reverse();
        const scope = ownerModules
            .map((parent) => parent.childForFieldName('name')?.text)
            .filter(Boolean)
            .join('::');
        const moduleLevel = !parents.some((parent) =>
            ['block', 'impl_item', 'trait_item', 'foreign_mod_item'].includes(parent.type),
        );
        const cfg = [node, ...ownerModules].some((item) => {
            const attrs = attributes(item);

            return attrs.has('cfg') || attrs.has('cfg_attr');
        });

        if (node.type === 'use_declaration') {
            const argument = node.childForFieldName('argument');

            if (!argument || node.hasError) {
                continue;
            }

            const paths: string[] = [];

            expandUse(argument, '', paths);

            for (const path of paths) {
                const site = moduleSite(node, path, 'use');

                site.data = { scope, cfg: String(cfg) };
                result.sites.push(site);
            }

            continue;
        }

        const name = node.childForFieldName('name');

        if (!moduleLevel || !name || name.isMissing) {
            continue;
        }

        const qualified = scope ? scope + '::' + name.text : name.text;
        const isModule = node.type === 'mod_item';

        if (isModule && !node.childForFieldName('body')) {
            const site = moduleSite(node, name.text, 'mod');
            const attrs = attributes(node);

            site.data = { scope, cfg: String(cfg) };

            if (attrs.has('path')) {
                site.data.path = literal(attrs.get('path') ?? '') ?? '';
            }

            result.sites.push(site);
        } else if (!cfg) {
            result.declarations!.push(qualified);
        }

        if (childOfType(node, 'visibility_modifier')) {
            result.exports.push(qualified);
        }
    }

    return result;
}

function moduleFile(
    site: ModuleSite,
    file: string,
    context: ResolveContext,
    crateRoot: boolean,
): Resolution {
    if (site.data?.cfg === 'true') {
        return reason(site, 'dynamic', 'Rust cfg selects the active module at build time');
    }

    const scope = (site.data?.scope ?? '').replaceAll('::', '/');
    const base = directory(file);
    const physicalName = file.split('/').at(-1)!.replace(/\.rs$/, '');
    let paths: (string | undefined)[];

    if (site.data?.path !== undefined) {
        if (scope || !site.data.path) {
            return reason(site, 'unresolved', 'Nested or nonliteral Rust path attribute');
        }

        paths = [joinPath(base, site.data.path)];
    } else {
        const prefix = crateRoot || physicalName === 'mod' ? '' : physicalName;
        const anchor = [prefix, scope, site.specifier].filter(Boolean).join('/');

        paths = [joinPath(base, anchor + '.rs'), joinPath(base, anchor + '/mod.rs')];
    }

    const matches = paths.filter(
        (path): path is string => path !== undefined && context.languageByPath.get(path) === 'Rust',
    );

    return fileTarget(site, matches, 'Rust module declaration and module-directory rules');
}

interface Crate {
    root: string;
    origins: Map<string, string[]>;
    declarations: Map<string, string[]>;
    complete: boolean;
}

function crateIndex(root: string, context: ResolveContext): Crate {
    return cached(context, 'rust:index:' + root, () => {
        const origins = new Map<string, string[]>();
        const declarations = new Map<string, string[]>();
        const queue = [{ file: root, scope: '', ancestry: [root] }];
        // A file can be included under many aliases. Avoid expanding an exponential module tree.
        const traversalLimit = Math.max(256, context.files.size * 4);
        let complete = true;

        for (let index = 0; index < queue.length; index++) {
            if (queue.length > traversalLimit) {
                complete = false;
                break;
            }

            const { file, scope, ancestry } = queue[index];
            const extraction = context.files.get(file);

            if (!extraction || origins.get(file)?.includes(scope)) {
                continue;
            }

            append(origins, file, scope);

            for (const symbol of extraction.declarations ?? []) {
                append(declarations, [scope, symbol].filter(Boolean).join('::'), file);
            }

            for (const site of extraction.sites.filter((item) => item.form === 'mod')) {
                const resolved = moduleFile(site, file, context, file === root);

                if (resolved.status !== 'internal' || ancestry.includes(resolved.to)) {
                    continue;
                }

                const childScope = [scope, site.data?.scope, site.specifier].filter(Boolean).join('::');

                append(declarations, childScope, resolved.to);
                queue.push({
                    file: resolved.to,
                    scope: childScope,
                    ancestry: [...ancestry, resolved.to],
                });
            }
        }

        return { root, origins, declarations, complete };
    });
}

function roots(cargo: string | undefined, context: ResolveContext): { library?: string; all: string[] } {
    return cached(context, 'rust:roots:' + (cargo ?? ''), () => {
        const config = manifest(cargo, context);
        const folder = cargo ? directory(cargo) : '';
        const lib = fields(config.lib);
        const candidate = joinPath(folder, typeof lib.path === 'string' ? lib.path : 'src/lib.rs');
        const library = candidate && context.files.has(candidate) ? candidate : undefined;
        const targets = new Set<string>();

        if (library) {
            targets.add(library);
        }

        const binary = joinPath(folder, 'src/main.rs');

        if (binary && context.files.has(binary) && fields(config.package).autobins !== false) {
            targets.add(binary);
        }

        for (const bin of records(config.bin)) {
            if (typeof bin.path === 'string') {
                const path = joinPath(folder, bin.path);

                if (path && context.files.has(path)) {
                    targets.add(path);
                }
            }
        }

        return { library, all: [...targets] };
    });
}

function cargoDependency(
    name: string,
    cargo: string,
    context: ResolveContext,
): { local?: string; external?: boolean } {
    const config = manifest(cargo, context);
    const dependencies = fields(config.dependencies);
    const entry = Object.keys(dependencies).find((key) => key.replaceAll('-', '_') === name);

    if (!entry) {
        return {};
    }

    let dependency = fields(dependencies[entry]);
    let folder = directory(cargo);

    if (dependency.workspace === true) {
        let current = cargo;
        let found = false;

        for (;;) {
            const workspace = fields(manifest(current, context).workspace);
            const inherited = fields(workspace.dependencies)[entry];

            if (inherited !== undefined) {
                folder = directory(current);
                dependency = fields(inherited);
                found = true;
                break;
            }

            if (!directory(current)) {
                break;
            }

            const above = joinPath(directory(directory(current)), 'Cargo.toml');
            const next = above && nearest(above, context, ['Cargo.toml']);

            if (!next || next === current) {
                break;
            }

            current = next;
        }

        if (!found) {
            return {};
        }
    }

    if (typeof dependency.path === 'string') {
        const path = joinPath(folder, dependency.path + '/Cargo.toml');
        const declaredName = fields(manifest(path, context).package).name;

        if (path && declaredName === (dependency.package ?? entry)) {
            return { local: path };
        }

        return {};
    }

    return { external: true };
}

function resolve(site: ModuleSite, context: ResolveContext): Resolution {
    const cargo = nearest(context.path, context, ['Cargo.toml']);
    const targets = roots(cargo, context);

    if (site.form === 'mod') {
        return moduleFile(site, context.path, context, targets.all.includes(context.path));
    }

    if (site.data?.cfg === 'true') {
        return reason(site, 'dynamic', 'Rust cfg controls this use declaration');
    }

    const tokens = site.specifier.replace(/^::/, '').split('::');
    const first = tokens[0];
    const external = cargo ? cargoDependency(first, cargo, context) : {};
    const candidates: string[] = [];

    if (tokens.at(-1) === '*') {
        tokens.pop();
    }

    if (external.local) {
        const library = roots(external.local, context).library;

        if (library) {
            const name = tokens.slice(1).join('::');
            const dependencyIndex = crateIndex(library, context);

            if (!dependencyIndex.complete) {
                return reason(site, 'unresolved', 'Aliased Rust module traversal limit reached');
            }

            candidates.push(...(name ? (dependencyIndex.declarations.get(name) ?? []) : [library]));
        }
    }

    for (const root of targets.all) {
        const crate = crateIndex(root, context);

        if (!crate.complete) {
            return reason(site, 'unresolved', 'Aliased Rust module traversal limit reached');
        }

        for (const origin of crate.origins.get(context.path) ?? []) {
            const tail = [...tokens];
            const prefix = [origin, site.data?.scope]
                .filter(Boolean)
                .join('::')
                .split('::')
                .filter(Boolean);

            if (first === 'crate') {
                prefix.length = 0;
                tail.shift();
            } else if (first === 'self') {
                tail.shift();
            } else if (first === 'super') {
                let outside = false;

                while (tail[0] === 'super') {
                    if (prefix.pop() === undefined) {
                        outside = true;
                    }

                    tail.shift();
                }

                if (outside) {
                    continue;
                }
            } else {
                // In the 2018+ editions a bare name may denote a local module or an external crate.
                if (first !== 'self' && !site.specifier.startsWith('::')) {
                    const local = [...prefix, ...tail].join('::');

                    candidates.push(...(crate.declarations.get(local) ?? []));
                }

                if (prefix.length) {
                    continue;
                }
            }

            const symbol = [...prefix, ...tail].join('::');

            candidates.push(...(symbol ? (crate.declarations.get(symbol) ?? []) : [root]));
        }
    }

    if (candidates.length && !external.external) {
        return fileTarget(site, candidates, 'Declared Rust module tree and qualified item path');
    }

    if (candidates.length) {
        return {
            ...reason(site, 'ambiguous', 'Both a local item and external crate are visible'),
            candidates: [...new Set(candidates), first],
        };
    }

    if (external.external || ['std', 'core', 'alloc'].includes(first)) {
        return reason(site, 'external', 'Cargo dependency or Rust standard library crate', 'package');
    }

    return reason(site, 'unresolved', 'Rust path is absent from the traced crate module tree');
}

export const rustAdapter: LanguageAdapter = { id: 'Rust', extract, resolve };
