import type { Node } from 'web-tree-sitter';

import type { Dependency, SourceMap } from './types';

export interface ModuleSite {
    specifier: string;
    expression: string;
    line: number;
    endLine: number;
    form: string;
    kind: Dependency['kind'];
    dynamic?: boolean;
    data?: Record<string, string>;
}

export interface Extraction {
    exports: string[];
    sites: ModuleSite[];
    namespace?: string;
    declarations?: string[];
    diagnostics?: string[];
}

export interface ParseContext {
    path: string;
    source: string;
    language: string;
    root: Node;
}

export interface ResolveContext {
    path: string;
    language: string;
    sources: SourceMap;
    files: ReadonlyMap<string, Extraction>;
    languageByPath: ReadonlyMap<string, string>;
    cache: Map<string, unknown>;
}

export interface Resolution {
    status: Dependency['status'];
    to: string;
    targetKind: NonNullable<Dependency['targetKind']>;
    resolution: string;
    candidates?: string[];
    members?: string[];
}

export interface LanguageAdapter {
    id: string;
    parseSource?(context: Omit<ParseContext, 'root'>): Extraction | Promise<Extraction>;
    extract?(context: ParseContext): Extraction | Promise<Extraction>;
    resolve?(site: ModuleSite, context: ResolveContext): Resolution | Promise<Resolution>;
}
