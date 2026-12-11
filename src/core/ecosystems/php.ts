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
    cached,
    childOfType,
    declarationIndex,
    exportedNames,
    fileTarget,
    literal,
    localFile,
    namedChildren,
    nearest,
    reason,
} from './shared';

const phpTypes = new Set([
    'class_declaration',
    'interface_declaration',
    'enum_declaration',
    'trait_declaration',
]);
const inclusions = new Set([
    'include_expression',
    'include_once_expression',
    'require_expression',
    'require_once_expression',
]);

function declarations(scope: Node, initial: string, result: Extraction): void {
    let namespace = initial;

    for (const node of namedChildren(scope)) {
        if (node.type === 'namespace_definition') {
            const name = node.childForFieldName('name')?.text ?? '';
            const block = node.childForFieldName('body');

            if (block) {
                declarations(block, name, result);
            } else {
                namespace = name;
            }
        } else if (phpTypes.has(node.type)) {
            const name = node.childForFieldName('name');

            if (name && !name.isMissing) {
                result.exports.push(name.text);
                result.declarations!.push(namespace ? namespace + '\\' + name.text : name.text);
            }
        }
    }
}

function extract({ root }: ParseContext): Extraction {
    const result: Extraction = { exports: [], declarations: [], sites: [] };

    declarations(root, '', result);

    for (const node of descendants(root, new Set([...inclusions, 'namespace_use_declaration']))) {
        if (node.hasError) {
            continue;
        }

        if (node.type === 'namespace_use_declaration') {
            const group = childOfType(node, 'namespace_use_group');
            const prefix = group ? (childOfType(node, 'namespace_name')?.text ?? '') : '';
            const clauses = namedChildren(group ?? node).filter(
                (child) =>
                    child.type === 'namespace_use_clause' || child.type === 'namespace_use_group_clause',
            );

            for (const clause of clauses) {
                const name = childOfType(clause, 'name', 'qualified_name', 'namespace_name');

                if (name) {
                    const qualified = (prefix ? prefix + '\\' + name.text : name.text).replace(
                        /^\\/,
                        '',
                    );
                    const site = moduleSite(node, qualified, 'use');
                    const tokens = [...node.children, ...clause.children];

                    site.data = {
                        symbolKind: tokens.some(
                            (token) => token?.type === 'function' || token?.type === 'const',
                        )
                            ? 'value'
                            : 'class',
                    };
                    result.sites.push(site);
                }
            }

            continue;
        }

        const argument = node.namedChild(0);

        if (!argument) {
            continue;
        }

        const site = moduleSite(node, argument.text, node.type.replace('_expression', ''));
        const left = argument.childForFieldName('left');
        const right = argument.childForFieldName('right');

        if (
            argument.type === 'binary_expression' &&
            left?.text === '__DIR__' &&
            right &&
            argument.children.some((token) => token?.text === '.') &&
            ['string', 'encapsed_string'].includes(right.type)
        ) {
            const value = literal(right.text);

            if (value?.startsWith('/') && !value.includes('$')) {
                site.specifier = value.slice(1);
                site.data = { anchor: '__DIR__' };
            } else {
                site.dynamic = true;
            }
        } else if (
            ['string', 'encapsed_string'].includes(argument.type) &&
            !argument.text.includes('$')
        ) {
            site.specifier = literal(argument.text) ?? argument.text;
        } else {
            site.dynamic = true;
        }

        result.sites.push(site);
    }

    exportedNames(result);

    return result;
}

function resolve(site: ModuleSite, context: ResolveContext): Resolution {
    if (site.dynamic) {
        return reason(site, 'dynamic', 'PHP inclusion needs runtime values', 'file');
    }

    if (site.data?.anchor === '__DIR__') {
        return localFile(
            site,
            context,
            directory(context.path),
            site.specifier,
            'PHP literal include relative to __DIR__',
        );
    }

    if (site.form !== 'use') {
        return reason(
            site,
            'unresolved',
            'Literal PHP inclusion depends on working directory or include_path',
            'file',
        );
    }

    if (site.data?.symbolKind === 'value') {
        return reason(site, 'unresolved', 'PHP function and constant autoloading is outside PSR-4');
    }

    const composer = nearest(context.path, context, ['composer.json']);
    const index = declarationIndex(context, 'php:declarations', (language) => language === 'PHP');
    const declarations = index.get(site.specifier) ?? [];

    if (!composer) {
        return fileTarget(
            site,
            declarations.filter((path) => !nearest(path, context, ['composer.json'])),
            'Fully qualified PHP declaration in source inventory; autoloading unverified',
        );
    }

    const config = manifest(composer, context);
    const mappings = fields(fields(config.autoload)['psr-4']);
    const prefixes = Object.keys(mappings)
        .filter((key) => site.specifier.startsWith(key))
        .sort((left, right) => right.length - left.length);

    for (const prefix of prefixes) {
        const directories = Array.isArray(mappings[prefix])
            ? (mappings[prefix] as unknown[])
            : [mappings[prefix]];
        const expected = new Set<string | undefined>();
        const relative = site.specifier.slice(prefix.length).replaceAll('\\', '/') + '.php';

        for (const path of directories) {
            if (typeof path === 'string') {
                expected.add(
                    joinPath(
                        directory(composer),
                        path.replace(/\/$/, '') + (path ? '/' : '') + relative,
                    ),
                );
            }
        }

        const candidates = declarations.filter((path) => expected.has(path));

        if (candidates.length) {
            return fileTarget(site, candidates, 'Composer PSR-4 mapping and matching class declaration');
        }
    }

    const lockPath = joinPath(directory(composer), 'composer.lock');
    const externalPrefixes = cached(context, 'php:locked:' + composer, () => {
        if (!lockPath || !context.sources[lockPath]) {
            return [];
        }

        try {
            const lock = fields(JSON.parse(context.sources[lockPath]));

            return records(lock.packages)
                .flatMap((record) => Object.keys(fields(fields(record.autoload)['psr-4'])))
                .filter(Boolean);
        } catch {
            return [];
        }
    });

    if (externalPrefixes.some((prefix) => site.specifier.startsWith(prefix))) {
        return reason(
            site,
            'external',
            'PSR-4 namespace declared by a locked Composer dependency',
            'package',
        );
    }

    return reason(site, 'unresolved', 'No matching class in Composer PSR-4 paths');
}

export const phpAdapter: LanguageAdapter = { id: 'PHP', extract, resolve };
