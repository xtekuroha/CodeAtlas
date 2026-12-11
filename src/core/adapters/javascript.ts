import type {
    Extraction,
    LanguageAdapter,
    ModuleSite,
    ParseContext,
    Resolution,
    ResolveContext,
} from '../plugin';
import type { ResolveImport } from '../types';

export async function parseJavascript(context: Omit<ParseContext, 'root'>): Promise<Extraction> {
    const { javascriptParser } = await import('../parser');
    const { file, imports } = javascriptParser.parse(context.path, context.source, context.language);

    return {
        exports: file.exports,
        declarations: file.declarations,
        diagnostics: file.diagnostics,
        sites: imports.map((site) => ({
            specifier: site.specifier,
            expression: site.expression ?? site.specifier,
            line: site.line,
            endLine: site.endLine ?? site.line,
            form: site.form,
            kind: site.kind,
            dynamic: site.computed,
        })),
    };
}

export async function resolveJavascript(site: ModuleSite, context: ResolveContext): Promise<Resolution> {
    let resolve = context.cache.get('js:resolver') as ResolveImport | undefined;

    if (!resolve) {
        const { dependencyResolver } = await import('../resolver');

        resolve = dependencyResolver(new Set(context.languageByPath.keys()), context.sources);
        context.cache.set('js:resolver', resolve);
    }

    const edge = resolve(context.path, { ...site, computed: site.dynamic ?? false });

    return {
        status: edge.status,
        to: edge.to,
        resolution: edge.resolution!,
        targetKind: edge.targetKind!,
    };
}

export const javascriptAdapters: LanguageAdapter[] = ['JS', 'TS', 'JSX', 'TSX'].map((id) => ({
    id,
    parseSource: parseJavascript,
    resolve: resolveJavascript,
}));
