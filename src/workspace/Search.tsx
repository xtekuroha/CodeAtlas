import { CornerDownLeft, Search as SearchIcon } from 'lucide-react';
import { type JSX, useMemo, useState } from 'react';

import type { Analysis } from '../core/types';
import { FileMark, Modal, VirtualRows } from './common';
export default function Search({
    analysis,
    onSelect,
    onClose,
}: {
    analysis: Analysis;
    onSelect: (path: string) => void;
    onClose: () => void;
}): JSX.Element {
    const [query, setQuery] = useState('');
    const [index, setIndex] = useState(0);
    const files = useMemo(
        () =>
            analysis.files.filter((file) =>
                file.path.toLowerCase().includes(query.trim().toLowerCase()),
            ),
        [query, analysis],
    );
    const pick = (path: string) => {
        onSelect(path);
        onClose();
    };

    return (
        <Modal title="Find file" onClose={onClose}>
            <div className="search-field">
                <SearchIcon />
                <input
                    autoFocus
                    aria-label="Search all project files"
                    placeholder="Search by file name or path…"
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setIndex(0);
                    }}
                    onKeyDown={(event) => {
                        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                            event.preventDefault();
                            setIndex((i) =>
                                Math.max(
                                    0,
                                    Math.min(files.length - 1, i + (event.key === 'ArrowDown' ? 1 : -1)),
                                ),
                            );
                        }

                        if (event.key === 'Enter' && files[index]) {
                            pick(files[index].path);
                        }
                    }}
                />
            </div>
            {files.length ? (
                <VirtualRows
                    label="Matching files"
                    height={34}
                    items={files}
                    style={{ height: Math.min(files.length, 10) * 34, flex: 'none' }}
                    scrollKey={index}
                    render={(file, i) => (
                        <button
                            className={'search-result' + (i === index ? ' chosen' : '')}
                            key={file.path}
                            onClick={() => pick(file.path)}
                        >
                            <FileMark lang={file.language} />
                            <span>{file.path}</span>
                            {i === index && <CornerDownLeft size={13} />}
                        </button>
                    )}
                />
            ) : (
                <path className="empty">No matching files.</path>
            )}
            <div className="search-foot">
                {files.length} matching files <span>↑ ↓ navigate · Enter to open</span>
            </div>
        </Modal>
    );
}
