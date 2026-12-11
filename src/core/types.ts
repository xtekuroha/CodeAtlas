export type SourceMap = Record<string, string>;
export type Lang = string;

export interface FileNode {
    path: string;
    language: Lang;
    lines: number;
    exports: string[];
    diagnostics?: string[];
    namespace?: string;
    declarations?: string[];
}

export interface Dependency {
    from: string;
    to: string;
    specifier: string;
    kind: 'runtime' | 'type';
    form: string;
    status: 'internal' | 'external' | 'unresolved' | 'ambiguous' | 'dynamic';
    line: number;
    endLine?: number;
    expression?: string;
    resolution?: string;
    targetKind?: 'file' | 'package' | 'namespace' | 'module' | 'project';
    candidates?: string[];
    members?: string[];
}

export interface GroupCycle {
    kind: string;
    names: string[];
    files: string[];
}

export interface Analysis {
    files: FileNode[];
    edges: Dependency[];
    cycles: string[][];
    groupCycles?: GroupCycle[];
    totalLines: number;
    incoming: Record<string, string[]>;
    outgoing: Record<string, string[]>;
    timings?: { parseMs: number; resolveMs: number; graphMs: number };
}

export type Progress = (stage: 'parse' | 'resolve' | 'graph', done: number, total: number) => void;

export interface ImportSite {
    specifier: string;
    computed: boolean;
    kind: Dependency['kind'];
    form: Dependency['form'];
    line: number;
    endLine?: number;
    expression?: string;
}

export interface ParsedFile {
    file: FileNode;
    imports: ImportSite[];
}

export interface SourceParser {
    language(path: string): Lang | undefined;
    parse(path: string, text: string, language: Lang): ParsedFile;
}

export type ResolveImport = (from: string, site: ImportSite) => Dependency;
export interface LanguageAdapter extends SourceParser {
    createResolver(files: Set<string>, sources: SourceMap): ResolveImport;
}
