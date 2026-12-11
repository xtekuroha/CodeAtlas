import { X } from 'lucide-react';
import { type CSSProperties, type JSX, type ReactNode, useEffect, useId, useRef, useState } from 'react';

import { languages } from '../core/languages';
import type { Lang } from '../core/types';
export const langNames: Record<string, string> = Object.fromEntries(
    languages.map((language) => [language.id, language.name]),
);
const fileMarks: Record<string, string> = {
    Python: 'Py',
    Markdown: 'MD',
    JavaScript: 'JS',
    TypeScript: 'TS',
    Config: 'CFG',
    PowerShell: 'PS',
    Rust: 'Rs',
    Kotlin: 'Kt',
    Shell: 'SH',
    'Objective-C': 'ObjC',
};

export const fileName = (path: string): string => path.split('/').pop() || path;
const formatNumber = (value: number): string => value.toLocaleString('en-US');

export const countLabel = (value: number, noun: string): string =>
    formatNumber(value) + ' ' + noun + (value === 1 ? '' : 's');
export function FileMark({ lang }: { lang: Lang }): JSX.Element {
    return (
        <span className={'filemark mark-' + lang.toLowerCase()} aria-hidden="true">
            {fileMarks[lang] ?? lang.slice(0, 4)}
        </span>
    );
}

export function IconButton({
    title,
    children,
    onClick,
    active = false,
    disabled = false,
}: {
    title: string;
    children: ReactNode;
    onClick: () => void;
    active?: boolean;
    disabled?: boolean;
}): JSX.Element {
    return (
        <button
            type="button"
            className={'icon-button' + (active ? ' active' : '')}
            title={title}
            aria-label={title}
            onClick={onClick}
            disabled={disabled}
        >
            {children}
        </button>
    );
}

export function Modal({
    title,
    onClose,
    children,
}: {
    title: string;
    onClose: () => void;
    children: ReactNode;
}): JSX.Element {
    const dialog = useRef<HTMLDialogElement>(null);
    const id = useId();

    useEffect(() => {
        const element = dialog.current!;

        element.showModal();

        return () => element.close();
    }, []);

    return (
        <dialog
            ref={dialog}
            className="dialog"
            aria-labelledby={id}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onClick={(event) => {
                if (event.target === dialog.current) {
                    const bounds = dialog.current!.getBoundingClientRect();

                    if (
                        event.clientX < bounds.left ||
                        event.clientX > bounds.right ||
                        event.clientY < bounds.top ||
                        event.clientY > bounds.bottom
                    ) {
                        onClose();
                    }
                }
            }}
        >
            <header>
                <h2 id={id}>{title}</h2>
                <IconButton title="Close dialog" onClick={onClose}>
                    <X />
                </IconButton>
            </header>
            {children}
        </dialog>
    );
}

export function VirtualRows<T>({
    items,
    height = 32,
    render,
    label,
    scrollKey,
    style,
}: {
    items: T[];
    height?: number;
    render: (item: T, index: number) => ReactNode;
    label: string;
    scrollKey?: number;
    style?: CSSProperties;
}): JSX.Element {
    const box = useRef<HTMLDivElement>(null);
    const [top, setTop] = useState(0);
    const [view, setView] = useState(350);

    useEffect(() => {
        const element = box.current!;
        const observer = new ResizeObserver(() => setView(element.clientHeight));

        observer.observe(element);

        return () => observer.disconnect();
    }, []);
    useEffect(() => {
        const element = box.current;

        if (!element || scrollKey == null || scrollKey < 0) {
            return;
        }

        const y = scrollKey * height;

        if (y < element.scrollTop || y + height > element.scrollTop + element.clientHeight) {
            element.scrollTop = Math.max(0, y - element.clientHeight / 2);
        }
    }, [scrollKey, height]);
    const first = Math.max(0, Math.min(items.length - 1, Math.floor(top / height) - 6));
    const stop = Math.min(items.length, first + Math.ceil(view / height) + 14);

    return (
        <div
            ref={box}
            className="virtual-rows"
            aria-label={label}
            style={style}
            onScroll={(event) => setTop(event.currentTarget.scrollTop)}
        >
            <div style={{ height: items.length * height, position: 'relative' }}>
                <div style={{ position: 'absolute', top: first * height, left: 0, minWidth: '100%' }}>
                    {items.slice(first, stop).map((item, offset) => render(item, first + offset))}
                </div>
            </div>
        </div>
    );
}

export function setting<T>(key: string, fallback: T): T {
    try {
        return JSON.parse(localStorage.getItem('atlas-' + key) ?? 'null') ?? fallback;
    } catch {
        return fallback;
    }
}

export function saveSetting(key: string, value: unknown): void {
    try {
        localStorage.setItem('atlas-' + key, JSON.stringify(value));
    } catch {
        /* Storage is optional in private sessions. */
    }
}
