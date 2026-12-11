import { ChevronRight, FileCode2, Folder, Layers, Package, Repeat2 } from 'lucide-react';
import type { KeyboardEvent, ReactElement } from 'react';

import { memberLabel, nodeColor } from './model';
import type { Box, ColorMode, MapNode, Theme } from './types';

interface CardProps {
    node: MapNode;
    box: Box;
    scale: number;
    selected: string | null;
    muted: boolean;
    routed: boolean;
    theme: Theme;
    colorMode: ColorMode;
    activate: (node: MapNode) => void;
    chooseFile: (path: string) => void;
    exploreFolder: (directory: string, members: string[]) => void;
}

function shorten(value: string, length: number): string {
    return value.length > length ? value.slice(0, length - 1) + '…' : value;
}

function keyAction(event: KeyboardEvent<SVGGElement>, action: () => void): void {
    if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        action();
    }
}

export function MapCard({
    node,
    box,
    scale,
    selected,
    muted,
    routed,
    theme,
    colorMode,
    activate,
    chooseFile,
    exploreFolder,
}: CardProps): ReactElement {
    const isFile = node.category === 'file';
    const isExternal = node.category === 'external' || node.category === 'entity';
    const isGroup = !isFile && !isExternal;
    const containsSelection = Boolean(selected && node.members.includes(selected));
    const compact = scale < 0.56;
    const expanded = scale >= 0.95 || containsSelection;
    const accent = nodeColor(node, colorMode, theme);
    const icon = isFile ? <FileCode2 size={18} /> : <Package size={18} />;
    const groupIcon = node.category === 'range' ? <Layers size={19} /> : <Folder size={19} />;
    const title = shorten(node.label, compact ? 17 : 20);
    const unit = node.category === 'range' ? 'item' : 'file';
    const groupFooter = node.members.length + ' ' + unit + (node.members.length === 1 ? '' : 's');
    const summary = isGroup ? groupFooter : (node.file?.language ?? node.targetKind ?? 'Package');
    const compactTitleSize = Math.min(28, Math.max(19, 13 / scale));
    const compactMetaSize = Math.min(23, Math.max(16, 11 / scale));
    const compactY = Math.max(46, box.height / 2 + 11);

    return (
        <g
            transform={`translate(${box.x} ${box.y})`}
            data-map-node={node.id}
            data-node-kind={node.category}
            data-map-module={isGroup ? node.directory || node.id : undefined}
            data-active={containsSelection || routed}
            data-muted={muted}
            className="map-card"
            role="button"
            tabIndex={0}
            aria-label={isGroup ? 'Explore ' + node.label : (node.file?.path ?? node.label)}
            onClick={() => activate(node)}
            onKeyDown={(event) => keyAction(event, () => activate(node))}
        >
            <title>{node.file?.path ?? (node.directory || node.label)}</title>
            <rect className="map-card-surface" width={box.width} height={box.height} rx="6" />
            {compact && (
                <>
                    <g transform={`translate(12 ${compactY - 47}) scale(1.2)`} color={accent}>
                        {isGroup ? groupIcon : icon}
                    </g>
                    <text
                        className="map-card-title compact"
                        x="12"
                        y={compactY}
                        style={{ fontSize: compactTitleSize }}
                    >
                        {shorten(node.label, Math.floor((box.width - 22) / (compactTitleSize * 0.53)))}
                    </text>
                    <text
                        className="map-card-summary"
                        x="42"
                        y={compactY - 30}
                        style={{ fontSize: compactMetaSize }}
                    >
                        {summary}
                    </text>
                </>
            )}
            {!compact && isGroup && (
                <>
                    <g transform="translate(13 12)" color={accent}>
                        {groupIcon}
                    </g>
                    <text className="map-card-title" x="39" y="27">
                        {title}
                    </text>
                    <ChevronRight className="map-open-icon" x={box.width - 22} y={14} size={14} />
                    <line className="map-card-rule" x1="0" x2={box.width} y1="39" y2="39" />
                    {node.previews.map((path, index) => {
                        const y = 44 + index * 24;
                        const selectable = !path.startsWith('\u0000');
                        const folderMembers = node.previewFolders?.get(path);
                        const openPreview = (): void => {
                            if (folderMembers) {
                                exploreFolder(path, folderMembers);
                            } else {
                                chooseFile(path);
                            }
                        };

                        return (
                            <g
                                key={path}
                                transform={`translate(0 ${y})`}
                                className="map-preview-row"
                                role={selectable ? 'button' : undefined}
                                tabIndex={selectable ? 0 : undefined}
                                aria-label={
                                    selectable
                                        ? (folderMembers ? 'Explore ' : 'Inspect ') + path
                                        : undefined
                                }
                                onClick={(event) => {
                                    if (selectable) {
                                        event.stopPropagation();
                                        openPreview();
                                    }
                                }}
                                onKeyDown={(event) => {
                                    if (selectable) {
                                        keyAction(event, openPreview);
                                    }
                                }}
                            >
                                <title>{path}</title>
                                <rect
                                    className={selected === path ? 'selected-preview' : 'preview-hit'}
                                    x="5"
                                    y="0"
                                    width={box.width - 10}
                                    height="23"
                                    rx="3"
                                />
                                {folderMembers ? (
                                    <Folder className="map-row-glyph" x="14" y="4" size={14} />
                                ) : (
                                    <FileCode2 className="map-row-glyph" x="14" y="4" size={14} />
                                )}
                                <text className="map-preview-name" x="37" y="16">
                                    {shorten(memberLabel(path), 23)}
                                </text>
                            </g>
                        );
                    })}
                    <text className="map-card-meta" x="14" y={box.height - 9}>
                        {groupFooter}
                    </text>
                    {node.cyclic && (
                        <Repeat2
                            className="map-cycle-glyph"
                            x={box.width - 28}
                            y={box.height - 21}
                            size={14}
                            aria-label="Contains a cyclic dependency"
                        />
                    )}
                </>
            )}
            {!compact && !isGroup && (
                <>
                    <g transform="translate(12 13)" color={accent}>
                        {icon}
                    </g>
                    <text className="map-card-title" x="37" y="27">
                        {title}
                    </text>
                    <text className="map-card-meta" x="14" y="52">
                        {expanded && node.file ? `${node.file.language} · ${node.lines} lines` : summary}
                    </text>
                    <text className="map-degree" x={box.width - 12} y="52" textAnchor="end">
                        {'↓ ' + node.incoming + '   ↑ ' + node.outgoing}
                    </text>
                    {node.cyclic && (
                        <Repeat2 className="map-cycle-glyph" x={box.width - 21} y="7" size={12} />
                    )}
                </>
            )}
        </g>
    );
}
