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
import { parseJavascript, resolveJavascript } from './javascript';

function attributes(tag: Node): Map<string, string> {
    const values = new Map<string, string>();

    for (const child of tag.namedChildren) {
        if (child?.type !== 'attribute') {
            continue;
        }

        const name = child.firstNamedChild?.text.toLowerCase();
        const value = child.namedChild(1);

        if (name && value) {
            const text =
                value.type === 'quoted_attribute_value'
                    ? (value.firstNamedChild?.text ?? '')
                    : value.text;

            values.set(name, text);
        }
    }

    return values;
}

function html({ root }: ParseContext): Extraction {
    const sites: ModuleSite[] = [];
    let base: string | undefined;

    for (const tag of descendants(root, new Set(['start_tag', 'self_closing_tag']))) {
        const name = tag.firstNamedChild?.text.toLowerCase();
        const props = attributes(tag);

        if (name === 'base' && base === undefined) {
            base = props.get('href');
        } else if (name === 'script' && props.get('src')) {
            sites.push(moduleSite(tag, props.get('src')!, 'script'));
        } else if (
            name === 'link' &&
            props.get('href') &&
            props.get('rel')?.toLowerCase().split(/\s+/).includes('stylesheet')
        ) {
            sites.push(moduleSite(tag, props.get('href')!, 'stylesheet'));
        }
    }

    for (const site of sites) {
        site.data = { base: base ?? '' };
    }

    return { sites, exports: [] };
}

function css({ root }: ParseContext): Extraction {
    const sites: ModuleSite[] = [];

    for (const statement of descendants(root, new Set(['import_statement']))) {
        const child = statement.firstNamedChild;
        let value: string | undefined;

        if (child?.type === 'string_value') {
            value = child.text;
        } else if (
            child?.type === 'call_expression' &&
            child.firstNamedChild?.text.toLowerCase() === 'url'
        ) {
            value = child.namedChild(1)?.firstNamedChild?.text;
        }

        if (value) {
            sites.push(moduleSite(statement, value.replace(/^(['"])([\s\S]*)\1$/, '$2'), '@import'));
        }
    }

    return { sites, exports: [] };
}

function resolve(site: ModuleSite, context: ResolveContext): Resolution {
    const base = site.data?.base ?? '';
    const raw = site.specifier;
    const missing: Resolution = {
        status: 'unresolved',
        to: raw,
        targetKind: 'file',
        resolution: 'Resource outside known document-relative paths',
    };
    const external = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

    if (external.test(raw) || external.test(base)) {
        return { ...missing, status: 'external', resolution: 'Absolute URL or external document base' };
    }

    if (
        raw.startsWith('/') ||
        base.startsWith('/') ||
        raw.includes('&') ||
        raw.includes('\\') ||
        /[{}<>]/.test(raw)
    ) {
        return missing;
    }

    const resource = raw.split(/[?#]/, 1)[0];
    const relativeBase = base.endsWith('/') ? base : directory(base);
    const start = joinPath(directory(context.path), relativeBase);
    let path: string | undefined;

    try {
        path = start === undefined ? undefined : joinPath(start, decodeURIComponent(resource));
    } catch {
        return missing;
    }

    if (!resource || !path || !context.languageByPath.has(path)) {
        return missing;
    }

    return {
        status: 'internal',
        to: path,
        targetKind: 'file',
        resolution: 'Document-relative resource URL',
    };
}

async function vue(context: ParseContext): Promise<Extraction> {
    const extraction: Extraction = { sites: [], exports: [], diagnostics: [] };
    const blocks = descendants(context.root, new Set(['script_element', 'style_element']));

    for (const block of blocks) {
        const tag = block.firstNamedChild;

        if (!tag) {
            continue;
        }

        const props = attributes(tag);
        const resource = props.get('src');

        if (resource) {
            const form = block.type === 'script_element' ? 'script' : 'stylesheet';

            extraction.sites.push(moduleSite(tag, resource, form));
            continue;
        }

        const raw = block.namedChildren.find((child) => child?.type === 'raw_text');
        const language = (props.get('lang') ?? 'js').toUpperCase();

        if (block.type !== 'script_element' || !raw || !['JS', 'JSX', 'TS', 'TSX'].includes(language)) {
            continue;
        }

        const embedded = await parseJavascript({ path: context.path, source: raw.text, language });
        const offset = raw.startPosition.row;

        for (const site of embedded.sites) {
            extraction.sites.push({
                ...site,
                line: site.line + offset,
                endLine: site.endLine + offset,
                data: { embedded: 'script' },
            });
        }

        extraction.exports.push(...embedded.exports);
        for (const diagnostic of embedded.diagnostics ?? []) {
            extraction.diagnostics!.push('Script block at line ' + (offset + 1) + ': ' + diagnostic);
        }
    }

    return extraction;
}

export const webAdapters: LanguageAdapter[] = [
    { id: 'HTML', extract: html, resolve },
    { id: 'CSS', extract: css, resolve },
    {
        id: 'Vue',
        extract: vue,
        resolve: (site, context) =>
            site.data?.embedded === 'script' ? resolveJavascript(site, context) : resolve(site, context),
    },
];
