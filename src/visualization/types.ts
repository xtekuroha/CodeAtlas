import type { Analysis, Dependency, FileNode } from '../core/types';

export type Theme = 'dark' | 'light';
export type ColorMode = 'directory' | 'language' | 'degree' | 'cycles';
export type MapMode = 'architecture' | 'dependencies' | 'focus' | 'cycles';
export type Direction = 'RIGHT' | 'DOWN';

export interface MapOptions {
    mode: MapMode;
    visiblePaths: ReadonlySet<string>;
    selected: string | null;
    showExternal: boolean;
    collapsed: ReadonlySet<string>;
    scope?: ReadonlySet<string>;
}

export interface MapNode {
    id: string;
    category: 'file' | 'module' | 'range' | 'external' | 'entity';
    label: string;
    directory: string;
    members: string[];
    file?: FileNode;
    cycleGroup?: string;
    targetKind?: Dependency['targetKind'];
    definitions?: string[];
    previews: string[];
    previewFolders?: Map<string, string[]>;
    incoming: number;
    outgoing: number;
    innerLinks: number;
    lines: number;
    cyclic: boolean;
    explicit: boolean;
}

export interface MapContainer {
    id: string;
    name: string;
    directory: string;
    parent?: string;
    members: string[];
}

export interface MapEdge {
    id: string;
    from: string;
    to: string;
    sites: Dependency[];
    kind: 'runtime' | 'type' | 'dynamic' | 'external';
}

export interface ArchitectureMap {
    nodes: MapNode[];
    edges: MapEdge[];
    containers: MapContainer[];
    parentOf: Map<string, string>;
    ownerOf: Map<string, string>;
}

export interface Point {
    x: number;
    y: number;
}

export interface Box extends Point {
    width: number;
    height: number;
}

export interface RoutedEdge {
    id: string;
    points: Point[];
    caption: Point;
}

export interface PlacedMap {
    width: number;
    height: number;
    nodes: Record<string, Box>;
    containers: Record<string, Box>;
    edges: RoutedEdge[];
    milliseconds: number;
}

export interface GraphViewProps {
    analysis: Analysis;
    selected: string | null;
    onSelect: (path: string) => void;
    visiblePaths: Set<string>;
    showExternal: boolean;
    colorMode: ColorMode;
    collapsed: Set<string>;
    onExpand: (directory: string) => void;
    theme: Theme;
    focusToken: number;
    resetToken: number;
    zoom: { tick: number; direction: 1 | -1 };
    isolated: boolean;
    mode?: MapMode;
    onSource?: (path: string, line: number) => void;
    onLayout?: (milliseconds: number) => void;
}

export interface LayoutInput {
    nodes: { id: string; parent?: string; width: number; height: number }[];
    containers: { id: string; parent?: string }[];
    edges: { id: string; from: string; to: string; count: number }[];
}
