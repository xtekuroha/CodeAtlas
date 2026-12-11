import ts from 'typescript';

import { bindingNames, collectBindings, lookup, staticString } from './bindings';
import { physicalLines } from './syntax';
import type { ImportSite, Lang, SourceParser } from './types';

const scripts: Record<Lang, ts.ScriptKind> = {
    JS: ts.ScriptKind.JS,
    JSX: ts.ScriptKind.JSX,
    TS: ts.ScriptKind.TS,
    TSX: ts.ScriptKind.TSX,
};

function language(path: string): Lang | undefined {
    path = path.toLowerCase();
    if (path.endsWith('.tsx')) {
        return 'TSX';
    }

    if (path.endsWith('.jsx')) {
        return 'JSX';
    }

    if (/\.[cm]?ts$/.test(path)) {
        return 'TS';
    }

    if (/\.[cm]?js$/.test(path)) {
        return 'JS';
    }
}

function bindingKinds(
    elements: readonly { isTypeOnly: boolean }[],
    runtime: boolean,
): ImportSite['kind'][] {
    const kinds: ImportSite['kind'][] = [];

    if (runtime || !elements.length || elements.some((element) => !element.isTypeOnly)) {
        kinds.push('runtime');
    }

    if (elements.some((element) => element.isTypeOnly)) {
        kinds.push('type');
    }

    return kinds;
}

export const javascriptParser: SourceParser = {
    language,
    parse(path, text, languageId) {
        const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scripts[languageId]);
        const scopes = collectBindings(file);
        const imports: ImportSite[] = [];
        const exports = new Set<string>();
        const declarations = new Set<string>();

        function add(
            expression: ts.Expression | undefined,
            form: ImportSite['form'],
            kind: ImportSite['kind'],
            at: ts.Node,
        ) {
            const literal = expression && staticString(expression, scopes);
            const specifier = literal ?? expression?.getText(file).slice(0, 240) ?? '(missing argument)';

            imports.push({
                specifier,
                computed: literal === undefined,
                form,
                kind,
                line: file.getLineAndCharacterOfPosition(at.getStart(file)).line + 1,
                endLine: file.getLineAndCharacterOfPosition(at.end).line + 1,
                expression: at.getText(file),
            });
        }

        function commonExports(node: ts.Expression): boolean {
            return (
                (ts.isIdentifier(node) &&
                    node.text === 'exports' &&
                    lookup(scopes, node) === undefined) ||
                (ts.isPropertyAccessExpression(node) &&
                    node.name.text === 'exports' &&
                    ts.isIdentifier(node.expression) &&
                    node.expression.text === 'module' &&
                    lookup(scopes, node.expression) === undefined)
            );
        }

        function visit(node: ts.Node) {
            if (node.parent === file && ts.isVariableStatement(node)) {
                for (const declaration of node.declarationList.declarations) {
                    for (const name of bindingNames(declaration.name)) {
                        declarations.add(name);
                    }
                }
            } else if (
                node.parent === file &&
                (ts.isFunctionDeclaration(node) ||
                    ts.isClassDeclaration(node) ||
                    ts.isInterfaceDeclaration(node) ||
                    ts.isTypeAliasDeclaration(node) ||
                    ts.isEnumDeclaration(node) ||
                    ts.isModuleDeclaration(node))
            ) {
                if (node.name) {
                    declarations.add(node.name.text);
                }
            }

            if (ts.isImportDeclaration(node)) {
                const clause = node.importClause;
                const named = clause?.namedBindings;
                const kinds = clause?.isTypeOnly
                    ? (['type'] as const)
                    : bindingKinds(
                          named && ts.isNamedImports(named) ? named.elements : [],
                          !!clause?.name,
                      );

                for (const kind of kinds) {
                    add(node.moduleSpecifier, 'import', kind, node);
                }
            } else if (ts.isExportDeclaration(node)) {
                const clause = node.exportClause;
                const named = clause && ts.isNamedExports(clause) ? clause.elements : [];

                if (node.moduleSpecifier) {
                    const kinds = node.isTypeOnly ? (['type'] as const) : bindingKinds(named, false);

                    for (const kind of kinds) {
                        add(node.moduleSpecifier, 'reexport', kind, node);
                    }
                }

                if (node.parent === file) {
                    if (
                        !clause &&
                        node.moduleSpecifier &&
                        ts.isStringLiteralLike(node.moduleSpecifier)
                    ) {
                        exports.add('* from ' + node.moduleSpecifier.text);
                    } else if (clause && ts.isNamespaceExport(clause)) {
                        exports.add(clause.name.text);
                    } else {
                        for (const element of named) {
                            exports.add(element.name.text);
                        }
                    }
                }
            } else if (
                ts.isImportEqualsDeclaration(node) &&
                ts.isExternalModuleReference(node.moduleReference)
            ) {
                add(
                    node.moduleReference.expression,
                    'require',
                    node.isTypeOnly ? 'type' : 'runtime',
                    node,
                );
            } else if (ts.isImportTypeNode(node)) {
                if (
                    ts.isLiteralTypeNode(node.argument) &&
                    ts.isStringLiteralLike(node.argument.literal)
                ) {
                    add(node.argument.literal, 'import', 'type', node);
                } else {
                    imports.push({
                        specifier: node.argument.getText(file).slice(0, 240),
                        computed: true,
                        form: 'import',
                        kind: 'type',
                        line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
                        endLine: file.getLineAndCharacterOfPosition(node.end).line + 1,
                        expression: node.getText(file),
                    });
                }
            } else if (ts.isCallExpression(node)) {
                if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
                    add(node.arguments[0], 'dynamic', 'runtime', node);
                } else if (
                    ts.isIdentifier(node.expression) &&
                    node.expression.text === 'require' &&
                    lookup(scopes, node.expression) === undefined
                ) {
                    add(node.arguments[0], 'require', 'runtime', node);
                }
            } else if (
                ts.isBinaryExpression(node) &&
                node.operatorToken.kind === ts.SyntaxKind.EqualsToken
            ) {
                const left = node.left;

                if (ts.isPropertyAccessExpression(left) && commonExports(left.expression)) {
                    exports.add(left.name.text);
                } else if (
                    ts.isElementAccessExpression(left) &&
                    commonExports(left.expression) &&
                    ts.isStringLiteralLike(left.argumentExpression)
                ) {
                    exports.add(left.argumentExpression.text);
                } else if (ts.isPropertyAccessExpression(left) && commonExports(left)) {
                    exports.add('module.exports');
                    if (ts.isObjectLiteralExpression(node.right)) {
                        for (const member of node.right.properties) {
                            if (
                                member.name &&
                                (ts.isIdentifier(member.name) || ts.isStringLiteralLike(member.name))
                            ) {
                                exports.add(member.name.text);
                            }
                        }
                    }
                }
            }

            if (node.parent === file && ts.isExportAssignment(node)) {
                exports.add(node.isExportEquals ? 'export =' : 'default');
            } else if (node.parent === file && ts.canHaveModifiers(node)) {
                const modifiers = ts.getModifiers(node);

                if (modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
                    if (modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)) {
                        exports.add('default');
                    } else if (ts.isVariableStatement(node)) {
                        for (const declaration of node.declarationList.declarations) {
                            for (const name of bindingNames(declaration.name)) {
                                exports.add(name);
                            }
                        }
                    } else {
                        const name = ts.getNameOfDeclaration(node as ts.Declaration);

                        if (name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name))) {
                            exports.add(name.text);
                        }
                    }
                }
            }

            ts.forEachChild(node, visit);
        }

        visit(file);
        const diagnostics =
            (file as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ??
            [];

        return {
            file: {
                path,
                language: languageId,
                lines: physicalLines(text),
                exports: [...exports].sort(),
                declarations: [...declarations].sort(),
                diagnostics: diagnostics.slice(0, 8).map((diagnostic) => {
                    const line = file.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1;

                    return (
                        'Line ' +
                        line +
                        ': ' +
                        ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')
                    );
                }),
            },
            imports,
        };
    },
};
