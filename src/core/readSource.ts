import type { Parser } from 'web-tree-sitter';

import type { LanguageInfo } from './languages';
import type { Extraction, LanguageAdapter } from './plugin';

export class SourceReader {
    private readonly parsers = new Map<string, Parser>();

    constructor(private readonly grammarAssets: Readonly<Record<string, string>> = {}) {}

    async read(
        path: string,
        source: string,
        language: LanguageInfo,
        adapter?: LanguageAdapter,
    ): Promise<Extraction> {
        const context = { path, source, language: language.id };

        if (adapter?.parseSource) {
            return adapter.parseSource(context);
        }

        if (!language.grammar) {
            return { exports: [], sites: [] };
        }

        const { createGrammarParser, syntaxDiagnostics } = await import('./treeSitter');
        let parser = this.parsers.get(language.grammar);

        if (!parser) {
            parser = await createGrammarParser(language.grammar, this.grammarAssets[language.grammar]);
            this.parsers.set(language.grammar, parser);
        }

        const tree = parser.parse(source);

        if (!tree) {
            throw new Error('Parser did not finish this source.');
        }

        try {
            const root = tree.rootNode;
            const extraction = (await adapter?.extract?.({ ...context, root })) ?? {
                exports: [],
                sites: [],
            };

            extraction.diagnostics = [...syntaxDiagnostics(root), ...(extraction.diagnostics ?? [])];

            return extraction;
        } finally {
            tree.delete();
        }
    }

    dispose(): void {
        for (const parser of this.parsers.values()) {
            parser.delete();
        }

        this.parsers.clear();
    }
}
