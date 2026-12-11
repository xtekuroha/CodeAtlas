import { type JSX, useMemo } from 'react';

import { VirtualRows } from './common';

interface Token {
    value: string;
    kind: string;
}
const lexicalTokens =
    /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\b(?:import|include|use|mod|from|export|default|function|const|let|var|interface|type|return|if|else|new|class|async|await|extends|implements|for|while|of|true|false|null|throw|try|catch|as|switch|case|break|pub|struct|namespace|using|package|func|def|static|fn|public|private|val|fun|trait|impl|require|end|in|None|self)\b|\b\d+(?:\.\d+)?\b)/g;

function tokenKind(value: string): string {
    if (value.startsWith('/') || value.startsWith('#')) {
        return 'comment';
    }

    if (/^['"`]/.test(value)) {
        return 'string';
    }

    if (/^\d/.test(value)) {
        return 'number';
    }

    return 'keyword';
}

function highlight(source: string): Token[][] {
    const rows: Token[][] = [[]];

    function append(text: string, kind: string): void {
        for (const [index, value] of text.split(/\r\n|[\r\n\u2028\u2029]/).entries()) {
            if (index > 0) {
                rows.push([]);
            }

            if (value) {
                rows[rows.length - 1].push({ value, kind });
            }
        }
    }

    let position = 0;

    for (const match of source.matchAll(lexicalTokens)) {
        append(source.slice(position, match.index), '');
        append(match[0], tokenKind(match[0]));
        position = match.index! + match[0].length;
    }

    append(source.slice(position), '');

    return rows;
}

export function SourceViewer({ source, line }: { source: string; line: number | null }): JSX.Element {
    const rows = useMemo(() => highlight(source), [source]);

    return (
        <VirtualRows
            items={rows}
            height={24}
            label="Highlighted source code"
            scrollKey={(line ?? 1) - 1}
            render={(tokens, index) => (
                <div
                    className={'code-line' + (index + 1 === line ? ' highlighted' : '')}
                    key={index}
                    data-source-line={index + 1}
                >
                    <span className="line-no">{index + 1}</span>
                    <code>
                        {tokens.map((token, position) => (
                            <span key={position} className={'tok-' + token.kind}>
                                {token.value}
                            </span>
                        ))}
                    </code>
                </div>
            )}
        />
    );
}
