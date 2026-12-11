import { type JSX, useState } from 'react';

import { languages, supportLevels } from '../core/languages';
import { Modal } from './common';

export function LanguageSupport({ onClose }: { onClose: () => void }): JSX.Element {
    const [query, setQuery] = useState('');
    const matches = languages.filter((language) =>
        language.name.toLowerCase().includes(query.trim().toLowerCase()),
    );

    return (
        <Modal title="Language support" onClose={onClose}>
            <div className="support-search">
                <input
                    autoFocus
                    aria-label="Filter languages"
                    placeholder="Find a language or file type…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                />
            </div>
            <div className="support-list">
                {matches.map((language) => (
                    <article key={language.id}>
                        <div>
                            <strong>{language.name}</strong>
                            <span>{supportLevels[language.level]}</span>
                        </div>
                        <p>{language.detail}</p>
                    </article>
                ))}
                {matches.length === 0 && <p>No matching languages.</p>}
            </div>
        </Modal>
    );
}
