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
    declarationIndex,
    exportedNames,
    fileTarget,
    namedChildren,
    reason,
} from './shared';

const namespaces = new Set(['namespace_declaration', 'file_scoped_namespace_declaration']);
const types = new Set([
    'class_declaration',
    'struct_declaration',
    'interface_declaration',
    'enum_declaration',
    'delegate_declaration',
    'record_declaration',
    'record_struct_declaration',
]);

function namespaceAt(node: Node): string {
    return ancestors(node)
        .reverse()
        .filter((parent) => namespaces.has(parent.type))
        .map((parent) => parent.childForFieldName('name')?.text ?? '')
        .filter(Boolean)
        .join('.');
}

function extract({ root }: ParseContext): Extraction {
    const result: Extraction = { exports: [], declarations: [], sites: [] };

    for (const node of descendants(root, new Set([...types, ...namespaces, 'using_directive']))) {
        const scope = namespaceAt(node);

        if (node.type === 'using_directive') {
            const name = namedChildren(node)
                .filter((child) =>
                    ['identifier', 'qualified_name', 'alias_qualified_name'].includes(child.type),
                )
                .at(-1);

            if (!name || node.hasError) {
                continue;
            }

            const site = moduleSite(node, name.text, 'using');

            site.data = {
                scope,
                alias: String(namedChildren(node).some((child) => child.type === 'name_equals')),
                static: String(node.children.some((child) => child?.type === 'static')),
            };
            result.sites.push(site);
            continue;
        }

        const name = node.childForFieldName('name');

        if (!name || name.isMissing || name.hasError) {
            continue;
        }

        if (namespaces.has(node.type)) {
            const complete = scope ? scope + '.' + name.text : name.text;
            const segments: string[] = [];

            for (const segment of complete.split('.')) {
                segments.push(segment);
                result.declarations!.push('namespace:' + segments.join('.'));
            }

            continue;
        }

        const owners = ancestors(node)
            .reverse()
            .filter((parent) => types.has(parent.type))
            .map((parent) => parent.childForFieldName('name')?.text ?? '');
        const qualified = [scope, ...owners, name.text].filter(Boolean).join('.');

        result.exports.push(name.text);
        result.declarations!.push(qualified);
    }

    exportedNames(result);

    return result;
}

function projectOf(path: string, context: ResolveContext): string[] {
    const directories = cached(context, 'dotnet:projects', () => {
        const projects = new Map<string, string[]>();

        for (const candidate of Object.keys(context.sources)) {
            if (candidate.endsWith('.csproj')) {
                append(projects, directory(candidate), candidate);
            }
        }

        return projects;
    });

    let folder = directory(path);

    for (;;) {
        const projects = directories.get(folder);

        if (projects) {
            return projects;
        }

        if (!folder) {
            return [];
        }

        folder = directory(folder);
    }
}

function references(projectPath: string, context: ResolveContext): Set<string> {
    return cached(context, 'dotnet:references:' + projectPath, () => {
        const result = new Set<string>();
        const project = fields(manifest(projectPath, context).Project);

        for (const group of records(project.ItemGroup)) {
            if (group['@_Condition']) {
                continue;
            }

            for (const ref of records(group.ProjectReference)) {
                if (
                    ref['@_Condition'] ||
                    typeof ref['@_Include'] !== 'string' ||
                    ref.ReferenceOutputAssembly === 'false'
                ) {
                    continue;
                }

                const path = joinPath(directory(projectPath), ref['@_Include'].replaceAll('\\', '/'));

                if (path !== undefined) {
                    result.add(path);
                }
            }
        }

        return result;
    });
}

function accessible(path: string, context: ResolveContext): boolean {
    const from = projectOf(context.path, context);
    const target = projectOf(path, context);

    if (from.length === 0 && target.length === 0) {
        return true;
    }

    return (
        from.length === 1 &&
        target.length === 1 &&
        (from[0] === target[0] || references(from[0], context).has(target[0]))
    );
}

function resolve(site: ModuleSite, context: ResolveContext): Resolution {
    const index = declarationIndex(context, 'dotnet:declarations', (language) => language === 'C#');
    const target = site.specifier.replace(/^global::/, '');
    const prefixes = site.specifier.startsWith('global::')
        ? []
        : (site.data?.scope ?? '').split('.').filter(Boolean);

    for (;;) {
        const qualified = [...prefixes, target].join('.');
        const members = (index.get('namespace:' + qualified) ?? []).filter((path) =>
            accessible(path, context),
        );

        if (members.length && site.data?.static !== 'true') {
            return {
                status: 'internal',
                to: qualified,
                targetKind: 'namespace',
                resolution: 'Declared namespace in current project or direct ProjectReference',
                members,
            };
        }

        if (site.data?.static === 'true' || site.data?.alias === 'true') {
            const matches = (index.get(qualified) ?? []).filter((path) => accessible(path, context));

            if (matches.length) {
                return fileTarget(
                    site,
                    matches,
                    'C# type declaration in visible projects; partial definitions may span files',
                );
            }
        }

        if (!prefixes.length) {
            break;
        }

        prefixes.pop();
    }

    if (target === 'System' || target.startsWith('System.')) {
        return reason(site, 'external', '.NET framework namespace outside the repository', 'namespace');
    }

    return reason(site, 'unresolved', 'No visible C# namespace or type declaration', 'namespace');
}

export const dotnetAdapter: LanguageAdapter = { id: 'C#', extract, resolve };
