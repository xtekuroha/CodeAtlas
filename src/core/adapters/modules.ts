import type { Extraction, LanguageAdapter, ParseContext } from '../plugin';
import { descendants, moduleSite } from '../syntax';

function swiftOrScala(context: ParseContext): Extraction {
    const sites: Extraction['sites'] = [];
    const declarations = new Set<string>();
    const types = new Set([
        'import_declaration',
        'class_declaration',
        'function_declaration',
        'protocol_declaration',
        'class_definition',
        'object_definition',
        'trait_definition',
        'enum_definition',
        'function_definition',
    ]);

    for (const node of descendants(context.root, types)) {
        if (node.type !== 'import_declaration') {
            const name = node.childForFieldName('name')?.text;

            if (name) {
                declarations.add(name);
            }

            continue;
        }

        if (context.language === 'Swift') {
            const identifier = node.namedChildren.find((child) => child?.type === 'identifier');

            if (identifier) {
                sites.push(moduleSite(node, identifier.text, 'import'));
            }
        } else {
            for (const path of node.childrenForFieldName('path')) {
                if (path) {
                    sites.push(moduleSite(node, path.text, 'import'));
                }
            }
        }
    }

    return { sites, exports: [], declarations: [...declarations] };
}

function elixir({ root }: ParseContext): Extraction {
    const sites: Extraction['sites'] = [];
    const declarations = new Set<string>();

    for (const node of descendants(root, new Set(['call']))) {
        const name = node.childForFieldName('target')?.text;
        const argument = node.namedChildren.find(
            (child) => child?.type === 'arguments',
        )?.firstNamedChild;

        if (!argument || !name) {
            continue;
        }

        if (name === 'defmodule' && argument.type === 'alias') {
            declarations.add(argument.text);
        } else if (['alias', 'import', 'require', 'use'].includes(name)) {
            const site = moduleSite(node, argument.text, name);

            site.dynamic = argument.type !== 'alias';
            sites.push(site);
        }
    }

    return { sites, exports: [], declarations: [...declarations] };
}

// These ecosystems commonly resolve namespaces through the build. Retain the source declaration
// instead of guessing an internal file by module basename.
export const moduleAdapters: LanguageAdapter[] = [
    { id: 'Swift', extract: swiftOrScala },
    { id: 'Scala', extract: swiftOrScala },
    { id: 'Elixir', extract: elixir },
];
