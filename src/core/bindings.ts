import ts from 'typescript';

type Bindings = WeakMap<ts.Node, Map<string, ts.Expression | null>>;

function scope(node: ts.Node, lexical: boolean): ts.Node {
    let parent = node.parent;

    while (!ts.isSourceFile(parent) && !ts.isFunctionLike(parent)) {
        if (
            lexical &&
            (ts.isBlock(parent) ||
                ts.isCaseBlock(parent) ||
                ts.isCatchClause(parent) ||
                ts.isForStatement(parent) ||
                ts.isForOfStatement(parent) ||
                ts.isForInStatement(parent))
        ) {
            break;
        }

        parent = parent.parent;
    }

    return parent;
}

export function bindingNames(name: ts.BindingName): string[] {
    return ts.isIdentifier(name)
        ? [name.text]
        : name.elements.flatMap((element) =>
              ts.isBindingElement(element) ? bindingNames(element.name) : [],
          );
}

/** Record lexical bindings for CommonJS globals and conservative constant-string evaluation. */
export function collectBindings(file: ts.SourceFile): Bindings {
    const scopes: Bindings = new WeakMap();

    function bind(owner: ts.Node, name: string, value: ts.Expression | null = null) {
        let locals = scopes.get(owner);

        if (!locals) {
            scopes.set(owner, (locals = new Map()));
        }

        locals.set(name, locals.has(name) ? null : value);
    }

    function visit(node: ts.Node) {
        if (ts.isVariableDeclaration(node)) {
            const flags = ts.isVariableDeclarationList(node.parent)
                ? node.parent.flags
                : ts.NodeFlags.Let;
            const owner = ts.isCatchClause(node.parent)
                ? node.parent
                : scope(node, !!(flags & ts.NodeFlags.BlockScoped));
            const value =
                flags & ts.NodeFlags.Const && ts.isIdentifier(node.name) ? node.initializer : undefined;

            for (const name of bindingNames(node.name)) {
                bind(owner, name, value ?? null);
            }
        } else if (ts.isParameter(node)) {
            for (const name of bindingNames(node.name)) {
                bind(node.parent, name);
            }
        } else if (
            (ts.isFunctionDeclaration(node) ||
                ts.isClassDeclaration(node) ||
                ts.isEnumDeclaration(node)) &&
            node.name
        ) {
            bind(scope(node, true), node.name.text);
        } else if ((ts.isFunctionExpression(node) || ts.isClassExpression(node)) && node.name) {
            bind(node, node.name.text);
        } else if (
            (ts.isImportClause(node) ||
                ts.isNamespaceImport(node) ||
                ts.isImportSpecifier(node) ||
                ts.isImportEqualsDeclaration(node)) &&
            node.name
        ) {
            bind(scope(node, true), node.name.text);
        }

        ts.forEachChild(node, visit);
    }

    visit(file);

    return scopes;
}

export function lookup(scopes: Bindings, node: ts.Identifier): ts.Expression | null | undefined {
    let current: ts.Node | undefined = node;

    while (current) {
        const locals = scopes.get(current);

        if (locals?.has(node.text)) {
            return locals.get(node.text);
        }

        current = current.parent;
    }

    return undefined;
}

export function staticString(node: ts.Expression, scopes: Bindings, depth = 0): string | undefined {
    // A small cap also bounds expansion of repeated constant concatenations.
    if (depth > 24) {
        return undefined;
    }

    if (ts.isStringLiteralLike(node)) {
        return node.text.length <= 8192 ? node.text : undefined;
    }

    if (
        ts.isParenthesizedExpression(node) ||
        ts.isAsExpression(node) ||
        ts.isSatisfiesExpression(node) ||
        ts.isNonNullExpression(node) ||
        ts.isTypeAssertionExpression(node)
    ) {
        return staticString(node.expression, scopes, depth + 1);
    }

    if (ts.isIdentifier(node)) {
        const value = lookup(scopes, node);

        if (value && value.end <= node.pos) {
            return staticString(value, scopes, depth + 1);
        }
    }

    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const left = staticString(node.left, scopes, depth + 1);

        if (left === undefined) {
            return undefined;
        }

        const right = staticString(node.right, scopes, depth + 1);

        if (right !== undefined && left.length + right.length <= 8192) {
            return left + right;
        }
    }

    if (ts.isTemplateExpression(node)) {
        let value = node.head.text;

        for (const part of node.templateSpans) {
            const text = staticString(part.expression, scopes, depth + 1);

            if (text === undefined || value.length + text.length + part.literal.text.length > 8192) {
                return undefined;
            }

            value += text + part.literal.text;
        }

        return value;
    }

    return undefined;
}
