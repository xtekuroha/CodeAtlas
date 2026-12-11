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
    const declarations = new Set<string>();

    for (const directive of descendants(root, new Set(['preproc_include']))) {
        const path = directive.childForFieldName('path');

        if (!path || directive.hasError) {
            continue;
        }

        const quoted = path.type === 'string_literal';
        const system = path.type === 'system_lib_string';
        const site = moduleSite(
            directive,
            quoted || system ? path.text.slice(1, -1) : path.text,
            'include',
        );

        site.dynamic = !quoted && !system;
        site.data = { lookup: system ? 'system' : 'quoted' };
        sites.push(site);
    }

    const named = new Set([
        'struct_specifier',
        'class_specifier',
        'enum_specifier',
        'union_specifier',
        'namespace_definition',
        'function_definition',
        'function_declarator',
        'type_definition',
        'class_interface',
        'class_implementation',
        'protocol_declaration',
    ]);

    for (const node of descendants(root, named)) {
        let name = node.childForFieldName('name') ?? node.childForFieldName('declarator');

        if (
            !name &&
            ['class_interface', 'class_implementation', 'protocol_declaration'].includes(node.type)
        ) {
            name = node.firstNamedChild;
        }

        while (name && name.childForFieldName('declarator')) {
            name = name.childForFieldName('declarator');
        }

        if (name && !name.hasError) {
            declarations.add(name.text);
        }
    }

    // Visibility depends on linkage and preprocessing; these are declarations, not guaranteed exports.
    return { sites, declarations: [...declarations], exports: [] };
}

interface IncludePaths {
    quote: string[];
    user: string[];
    system: string[];
}

interface CompileCommand {
    directory?: string;
    file?: string;
    arguments?: string[];
    command?: string;
}

function absolute(path: string): boolean {
    return path.startsWith('/') || /^[A-Za-z]:\//.test(path);
}

function lexicalPath(input: string): string {
    const prefix = input.startsWith('/') ? '/' : '';
    const parts: string[] = [];

    for (const part of input.split('/')) {
        if (part === '..' && parts.length > 0 && parts[parts.length - 1] !== '..') {
            parts.pop();
        } else if (part && part !== '.') {
            parts.push(part);
        }
    }

    return prefix + parts.join('/');
}

function portable(path: string): string {
    return path.replaceAll('\\', '/');
}

/** Split quoted compiler arguments as data. Shell operators, substitutions and response files are never expanded. */
function argumentsOf(command: CompileCommand): string[] {
    if (Array.isArray(command.arguments)) {
        return command.arguments.filter((argument): argument is string => typeof argument === 'string');
    }

    if (typeof command.command !== 'string' || /[;&|$]/.test(command.command)) {
        return [];
    }

    const tokens: string[] = [];
    let token = '';
    let quote = '';

    for (const character of command.command) {
        if (quote && character === quote) {
            quote = '';
        } else if (!quote && (character === '"' || character === "'")) {
            quote = character;
        } else if (!quote && /\s/.test(character)) {
            if (token) {
                tokens.push(token);
                token = '';
            }
        } else {
            token += character;
        }
    }

    if (token) {
        tokens.push(token);
    }

    return quote ? [] : tokens;
}

function commandsFor(context: ResolveContext): Map<string, IncludePaths[]> {
    const cached = context.cache.get('c:commands') as Map<string, IncludePaths[]> | undefined;

    if (cached) {
        return cached;
    }

    const commands = new Map<string, IncludePaths[]>();
    const sourcePaths = [...context.languageByPath]
        .filter(([, language]) => ['C', 'C++', 'Objective-C'].includes(language))
        .map(([path]) => path);

    for (const [database, source] of Object.entries(context.sources)) {
        if (database !== 'compile_commands.json' && !database.endsWith('/compile_commands.json')) {
            continue;
        }

        let entries: unknown;

        try {
            entries = JSON.parse(source);
        } catch {
            continue;
        }

        if (!Array.isArray(entries)) {
            continue;
        }

        for (const command of entries as CompileCommand[]) {
            if (!command || typeof command.file !== 'string' || typeof command.directory !== 'string') {
                continue;
            }

            const working = portable(command.directory);
            const base = absolute(working) ? working : joinPath(directory(database), working);

            if (base === undefined) {
                continue;
            }

            const file = portable(command.file);
            const location = lexicalPath(absolute(file) ? file : (base ? base + '/' : '') + file);
            let repositoryRoot = '';
            let filePath = location;

            if (absolute(location)) {
                // Relocate a database from another machine only with a unique, multi-segment path anchor.
                const matches = sourcePaths.filter(
                    (path) => path.includes('/') && location.endsWith('/' + path),
                );

                if (matches.length !== 1) {
                    continue;
                }

                filePath = matches[0];
                repositoryRoot = location.slice(0, -filePath.length);
            }

            if (!context.languageByPath.has(filePath)) {
                continue;
            }

            const paths: IncludePaths = { quote: [], user: [], system: [] };
            const tokens = argumentsOf(command);

            for (let index = 0; index < tokens.length; index++) {
                const token = tokens[index];
                const flag = ['-isystem', '-iquote', '-I', '/I'].find((name) => token.startsWith(name));

                if (!flag) {
                    continue;
                }

                const value = portable(token.slice(flag.length) || tokens[++index] || '');

                if (!value || /[$%]/.test(value)) {
                    continue;
                }

                const absoluteDirectory = lexicalPath(
                    absolute(value) ? value : (base ? base + '/' : '') + value,
                );
                let mapped = absoluteDirectory;

                if (absolute(absoluteDirectory)) {
                    if (!repositoryRoot || !(absoluteDirectory + '/').startsWith(repositoryRoot)) {
                        continue;
                    }

                    mapped = absoluteDirectory.slice(repositoryRoot.length);
                }

                if (mapped.startsWith('..')) {
                    continue;
                }

                if (flag === '-isystem') {
                    paths.system.push(mapped);
                } else if (flag === '-iquote') {
                    paths.quote.push(mapped);
                } else {
                    paths.user.push(mapped);
                }
            }

            const variants = commands.get(filePath) ?? [];

            variants.push(paths);
            commands.set(filePath, variants);
        }
    }

    context.cache.set('c:commands', commands);

    return commands;
}

function resolve(site: ModuleSite, context: ResolveContext): Resolution {
    const system = site.data?.lookup === 'system';
    const local = joinPath(directory(context.path), site.specifier);

    if (!system && local && context.languageByPath.has(local)) {
        return {
            status: 'internal',
            to: local,
            targetKind: 'file',
            resolution: 'Quoted include relative to declaring file',
        };
    }

    const variants = commandsFor(context).get(context.path) ?? [];
    const targets = new Set<string>();
    let missing = false;

    for (const paths of variants) {
        const roots = system
            ? [...paths.user, ...paths.system]
            : [...paths.quote, ...paths.user, ...paths.system];
        const target = roots
            .map((root) => joinPath(root, site.specifier))
            .find((path) => path !== undefined && context.languageByPath.has(path));

        if (target) {
            targets.add(target);
        } else {
            missing = true;
        }
    }

    if (targets.size === 1 && !missing) {
        return {
            status: 'internal',
            to: [...targets][0],
            targetKind: 'file',
            resolution: 'Compilation database include search order',
        };
    }

    if (targets.size > 0) {
        return {
            status: 'ambiguous',
            to: site.specifier,
            targetKind: 'file',
            candidates: [...targets].sort(),
            resolution: 'Compilation command variants disagree',
        };
    }

    return {
        status: system ? 'external' : 'unresolved',
        to: site.specifier,
        targetKind: 'file',
        resolution: system
            ? 'System include outside known search roots'
            : 'Header absent from known search roots',
    };
}

export const cAdapters: LanguageAdapter[] = ['C', 'C++', 'Objective-C'].map((id) => ({
    id,
    extract,
    resolve,
}));
