import type { LanguageAdapter } from '../plugin';

export const configurationAdapters: LanguageAdapter[] = [
    {
        id: 'JSON',
        parseSource({ source }) {
            try {
                JSON.parse(source);

                return { sites: [], exports: [], diagnostics: [] };
            } catch (error) {
                return {
                    sites: [],
                    exports: [],
                    diagnostics: [error instanceof Error ? error.message : 'Invalid JSON document.'],
                };
            }
        },
    },
    {
        id: 'TOML',
        async parseSource({ source }) {
            const { parse } = await import('smol-toml');

            try {
                parse(source);

                return { sites: [], exports: [], diagnostics: [] };
            } catch (error) {
                return {
                    sites: [],
                    exports: [],
                    diagnostics: [error instanceof Error ? error.message : 'Invalid TOML document.'],
                };
            }
        },
    },
    {
        id: 'YAML',
        async parseSource({ source }) {
            const { parseAllDocuments } = await import('yaml');
            // Keep YAML as syntax nodes. Never materialize aliases or construct tagged values.
            const documents = parseAllDocuments(source, {
                schema: 'failsafe',
                logLevel: 'silent',
                prettyErrors: false,
            });
            const diagnostics = documents.flatMap((document) =>
                document.errors.map((error) => error.message),
            );

            return { sites: [], exports: [], diagnostics: diagnostics.slice(0, 8) };
        },
    },
];
