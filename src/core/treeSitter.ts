import { Language, type Node, Parser } from 'web-tree-sitter';
import runtimeWasm from 'web-tree-sitter/tree-sitter.wasm?url';

const assets = import.meta.glob<string>(
    '/node_modules/tree-sitter-wasms/out/tree-sitter-{bash,c,cpp,c_sharp,css,dart,elixir,go,html,java,kotlin,lua,objc,php,python,ruby,rust,scala,swift,vue,zig}.wasm',
    { eager: true, import: 'default', query: '?url' },
);
const loaded = new Map<string, Promise<Language>>();
let runtime: Promise<void> | undefined;

export async function createGrammarParser(grammar: string, assetUrl?: string): Promise<Parser> {
    // Node's native WASM loader reads paths; browser workers use Vite's locally hosted assets.
    runtime ??= import.meta.env.SSR ? Parser.init() : Parser.init({ locateFile: () => runtimeWasm });
    await runtime;

    const relative = 'node_modules/tree-sitter-wasms/out/tree-sitter-' + grammar + '.wasm';
    const url = assetUrl ?? (import.meta.env.SSR ? relative : assets['/' + relative]);

    if (!url) {
        throw new Error('No bundled grammar for ' + grammar);
    }

    let loading = loaded.get(url);

    if (!loading) {
        loading = Language.load(url);
        loaded.set(url, loading);
    }

    const language = await loading;
    const parser = new Parser();

    parser.setLanguage(language);

    return parser;
}

export function syntaxDiagnostics(root: Node): string[] {
    const problems: string[] = [];
    const pending = [root];

    while (pending.length > 0 && problems.length < 8) {
        const node = pending.pop()!;

        if (node.isMissing || node.isError) {
            const location = 'line ' + (node.startPosition.row + 1);
            const message = node.isMissing ? 'Missing ' + node.type : 'Unrecognized syntax';

            problems.push(message + ' at ' + location + '.');
        } else if (node.hasError) {
            for (let index = node.childCount - 1; index >= 0; index--) {
                const child = node.child(index);

                if (child && (child.hasError || child.isMissing)) {
                    pending.push(child);
                }
            }
        }
    }

    return problems;
}
