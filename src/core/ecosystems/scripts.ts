import { directory } from '../paths';
import type {
    Extraction,
    LanguageAdapter,
    ModuleSite,
    ParseContext,
    Resolution,
    ResolveContext,
} from '../plugin';
import { descendants, moduleSite } from '../syntax';
import { childOfType, literal, localFile, namedChildren, reason } from './shared';

function extractRuby({ root }: ParseContext): Extraction {
    const sites: ModuleSite[] = [];

    for (const call of descendants(root, new Set(['call']))) {
        const name = call.childForFieldName('method')?.text;
        const receiver = call.childForFieldName('receiver')?.text;

        if (
            call.hasError ||
            (name !== 'require_relative' && name !== 'require') ||
            (receiver && receiver !== 'Kernel')
        ) {
            continue;
        }

        const args = call.childForFieldName('arguments');
        const argumentsList = args ? namedChildren(args) : [];
        const first = argumentsList[0];

        if (!first || argumentsList.length !== 1) {
            continue;
        }

        const path =
            first.type === 'string' && !childOfType(first, 'interpolation')
                ? literal(first.text)
                : undefined;
        const site = moduleSite(call, path ?? first.text, name);

        site.dynamic = path === undefined;
        sites.push(site);
    }

    return { exports: [], sites };
}

function resolveRuby(site: ModuleSite, context: ResolveContext): Resolution {
    if (site.dynamic) {
        return reason(site, 'dynamic', 'Ruby require argument is computed');
    }

    if (site.form !== 'require_relative') {
        return reason(site, 'unresolved', 'Ruby require uses the runtime load path or installed gems');
    }

    const path = site.specifier.endsWith('.rb') ? site.specifier : site.specifier + '.rb';

    return localFile(
        site,
        context,
        directory(context.path),
        path,
        'Ruby require_relative source directory',
    );
}

function extractShell({ root }: ParseContext): Extraction {
    const sites: ModuleSite[] = [];

    for (const command of descendants(root, new Set(['command']))) {
        const name = command.childForFieldName('name')?.text;
        const operand = command.childForFieldName('argument');

        if (!operand || command.hasError || (name !== 'source' && name !== '.')) {
            continue;
        }

        const anchored = /^"\$\{BASH_SOURCE\[0\]%\/\*\}\/([^"$\\\x60]+)"$/.exec(operand.text);
        const value = operand.type === 'word' ? operand.text : literal(operand.text);
        const site = moduleSite(command, anchored?.[1] ?? value ?? operand.text, name);

        if (anchored) {
            site.data = { scriptRelative: 'true' };
        } else {
            site.dynamic = value === undefined || /[$\\\x60*?]/.test(value);
        }

        sites.push(site);
    }

    return { exports: [], sites };
}

function resolveShell(site: ModuleSite, context: ResolveContext): Resolution {
    if (site.dynamic) {
        return reason(
            site,
            'dynamic',
            'Shell source path depends on expansion or a command substitution',
        );
    }

    if (site.data?.scriptRelative === 'true') {
        return localFile(
            site,
            context,
            directory(context.path),
            site.specifier,
            'Bash source file explicitly anchored to BASH_SOURCE[0]',
        );
    }

    return reason(site, 'unresolved', 'Shell source searches the working directory or PATH', 'file');
}

function extractZig({ root }: ParseContext): Extraction {
    const sites: ModuleSite[] = [];

    for (const call of descendants(root, new Set(['builtin_function']))) {
        if (call.hasError || childOfType(call, 'builtin_identifier')?.text !== '@import') {
            continue;
        }

        const operand = childOfType(call, 'arguments')?.namedChild(0);

        if (operand) {
            const path = operand.type === 'string' ? literal(operand.text) : undefined;
            const site = moduleSite(call, path ?? operand.text, '@import');

            site.dynamic = path === undefined;
            sites.push(site);
        }
    }

    return { exports: [], sites };
}

function resolveZig(site: ModuleSite, context: ResolveContext): Resolution {
    if (site.dynamic) {
        return reason(site, 'dynamic', 'Zig comptime expression is not evaluated');
    }

    if (site.specifier.endsWith('.zig')) {
        return localFile(
            site,
            context,
            directory(context.path),
            site.specifier,
            'Zig source-relative file import',
        );
    }

    if (site.specifier === 'std' || site.specifier === 'builtin') {
        return reason(site, 'external', 'Zig standard or compiler-provided module');
    }

    return reason(site, 'unresolved', 'Named Zig module requires build.zig module declarations');
}

export const rubyAdapter: LanguageAdapter = { id: 'Ruby', extract: extractRuby, resolve: resolveRuby };
export const shellAdapter: LanguageAdapter = {
    id: 'Shell',
    extract: extractShell,
    resolve: resolveShell,
};
export const zigAdapter: LanguageAdapter = { id: 'Zig', extract: extractZig, resolve: resolveZig };
