import {
    ChevronDown,
    ChevronRight,
    ChevronsDownUp,
    ChevronsUpDown,
    Folder,
    FolderOpen,
    FolderTree,
    Layers2,
    PanelLeftClose,
    Search,
    X,
} from 'lucide-react';
import { type JSX, useEffect, useMemo, useState } from 'react';

import type { Analysis, FileNode } from '../core/types';
import { FileMark, fileName, IconButton, VirtualRows } from './common';

interface Directory {
    path: string;
    dirs: Map<string, Directory>;
    files: FileNode[];
}
type Row = { path: string; depth: number; file?: FileNode };
function indexTree(files: FileNode[]) {
    const directories: string[] = [];
    const root: Directory = { path: '', dirs: new Map(), files: [] };

    for (const file of files) {
        let dir = root;

        for (const name of file.path.split('/').slice(0, -1)) {
            if (!dir.dirs.has(name)) {
                dir.dirs.set(name, {
                    path: dir.path ? dir.path + '/' + name : name,
                    dirs: new Map(),
                    files: [],
                });
                directories.push(dir.dirs.get(name)!.path);
            }

            dir = dir.dirs.get(name)!;
        }

        dir.files.push(file);
    }

    return { root, directories };
}

export function Explorer({
    analysis,
    name,
    selected,
    onSelect,
    onHide,
    grouped,
    onGroup,
}: {
    analysis: Analysis;
    name: string;
    selected: string | null;
    onSelect: (path: string) => void;
    onHide: () => void;
    grouped: Set<string>;
    onGroup: (path: string) => void;
}): JSX.Element {
    const { root, directories } = useMemo(() => indexTree(analysis.files), [analysis]);
    const [closedDirectories, setClosedDirectories] = useState<Set<string>>(() => new Set());
    const [query, setQuery] = useState('');

    useEffect(() => {
        if (!selected) {
            return;
        }

        setClosedDirectories(
            (old) => new Set([...old].filter((path) => !selected.startsWith(path + '/'))),
        );
    }, [selected]);
    const rows = useMemo(() => {
        const list: Row[] = [];

        function walk(dir: Directory, depth: number) {
            for (const sub of [...dir.dirs.values()].sort((left, right) =>
                left.path.localeCompare(right.path),
            )) {
                const pos = list.length;

                list.push({ path: sub.path, depth });
                if (query || !closedDirectories.has(sub.path)) {
                    walk(sub, depth + 1);
                }

                if (query && list.length === pos + 1) {
                    list.pop();
                }
            }

            for (const file of dir.files) {
                if (file.path.toLowerCase().includes(query.toLowerCase())) {
                    list.push({ path: file.path, file, depth });
                }
            }
        }

        walk(root, 0);

        return list;
    }, [root, closedDirectories, query]);

    function toggle(path: string) {
        setClosedDirectories((old) => {
            const nextCollapsed = new Set(old);

            if (nextCollapsed.has(path)) {
                nextCollapsed.delete(path);
            } else {
                nextCollapsed.add(path);
            }

            return nextCollapsed;
        });
    }

    return (
        <>
            <div className="panel-title">
                <span>
                    <FolderTree /> Explorer
                </span>
                <IconButton title="Hide explorer" onClick={onHide}>
                    <PanelLeftClose />
                </IconButton>
            </div>
            <div className="tree-search">
                <Search />
                <input
                    aria-label="Filter file tree"
                    placeholder="Filter files…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                />
                {query && (
                    <button aria-label="Clear file filter" onClick={() => setQuery('')}>
                        <X size={12} />
                    </button>
                )}
            </div>
            <div className="tree-root">
                <span title={name}>{name.split('/').at(-1)}</span>
                <IconButton
                    title={closedDirectories.size ? 'Expand folders' : 'Collapse folders'}
                    onClick={() =>
                        setClosedDirectories(closedDirectories.size ? new Set() : new Set(directories))
                    }
                >
                    {closedDirectories.size ? <ChevronsUpDown /> : <ChevronsDownUp />}
                </IconButton>
            </div>
            {!rows.length && <path className="empty small">No matching files.</path>}
            <VirtualRows
                items={rows}
                label="Project file tree"
                scrollKey={rows.findIndex((row) => row.path === selected)}
                render={(row) => (
                    <div
                        key={row.path}
                        className={'tree-row' + (row.path === selected ? ' selected' : '')}
                        style={{ paddingLeft: 8 + Math.min(row.depth, 12) * 13 }}
                    >
                        <button
                            className="tree-item"
                            title={row.path}
                            onClick={() => (row.file ? onSelect(row.path) : toggle(row.path))}
                        >
                            {row.file ? (
                                <>
                                    <span className="tree-indent" />
                                    <FileMark lang={row.file.language} />
                                </>
                            ) : (
                                <>
                                    {closedDirectories.has(row.path) && !query ? (
                                        <ChevronRight size={12} />
                                    ) : (
                                        <ChevronDown size={12} />
                                    )}{' '}
                                    {closedDirectories.has(row.path) && !query ? (
                                        <Folder size={15} />
                                    ) : (
                                        <FolderOpen size={15} />
                                    )}
                                </>
                            )}
                            <span>{fileName(row.path)}</span>
                        </button>
                        {!row.file && (
                            <button
                                className={'group-dir' + (grouped.has(row.path) ? ' grouped' : '')}
                                title={
                                    (grouped.has(row.path) ? 'Expand ' : 'Group ') + row.path + ' on map'
                                }
                                aria-label={
                                    (grouped.has(row.path) ? 'Expand ' : 'Group ') + row.path + ' on map'
                                }
                                onClick={() => onGroup(row.path)}
                            >
                                <Layers2 size={13} />
                            </button>
                        )}
                    </div>
                )}
            />
        </>
    );
}
