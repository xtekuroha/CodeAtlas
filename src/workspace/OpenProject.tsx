import { ArrowRight, ChevronDown, GitBranch, Github, LoaderCircle } from 'lucide-react';
import { type JSX, useEffect, useRef, useState } from 'react';

import { listBranches } from '../providers';
interface RepositoryFormProps {
    onOpen: (url: string, branch: string) => void;
    initialUrl?: string;
    initialBranch?: string;
    disabled: boolean;
}
export default function OpenProject({
    onOpen,
    initialUrl = '',
    initialBranch = '',
    disabled,
}: RepositoryFormProps): JSX.Element {
    const [url, setUrl] = useState(initialUrl);
    const [branch, setBranch] = useState(initialBranch);
    const [branches, setBranches] = useState<string[]>([]);
    const [chooseBranch, setChooseBranch] = useState(Boolean(initialBranch));
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const active = useRef<AbortController | null>(null);

    useEffect(() => () => active.current?.abort(), []);
    async function fetchBranches(): Promise<void> {
        active.current?.abort();
        const controller = new AbortController();

        active.current = controller;
        setLoading(true);
        setError('');
        try {
            const values = await listBranches(url.trim(), controller.signal);

            if (!controller.signal.aborted) {
                setBranches(values);
                setBranch((previous) => previous || values[0] || '');
            }
        } catch (failure) {
            if (!controller.signal.aborted) {
                setError(failure instanceof Error ? failure.message : String(failure));
            }
        } finally {
            if (active.current === controller) {
                setLoading(false);
            }
        }
    }

    return (
        <form
            className="repository-form"
            onSubmit={(event) => {
                event.preventDefault();
                if (url.trim()) {
                    onOpen(url.trim(), branch.trim());
                }
            }}
        >
            <label htmlFor="repository-url">GitHub repository</label>
            <div className="repository-address">
                <Github size={19} />
                <input
                    id="repository-url"
                    aria-label="GitHub repository"
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="github.com/owner/repository"
                    value={url}
                    onChange={(event) => {
                        active.current?.abort();
                        setUrl(event.target.value);
                        setBranch('');
                        setBranches([]);
                        setError('');
                    }}
                    required
                />
            </div>
            <div className="form-actions">
                <button type="submit" className="primary" disabled={!url.trim() || disabled}>
                    Open repository <ArrowRight size={16} />
                </button>
                <button
                    type="button"
                    className="branch-toggle"
                    aria-expanded={chooseBranch}
                    onClick={() => setChooseBranch(!chooseBranch)}
                >
                    <GitBranch size={16} />
                    {branch || 'Default branch'}
                    <ChevronDown size={13} />
                </button>
            </div>
            {chooseBranch && (
                <div className="branch-options">
                    <label htmlFor="branch-name">Branch</label>
                    <div>
                        <input
                            id="branch-name"
                            value={branch}
                            placeholder="Default branch"
                            onChange={(event) => setBranch(event.target.value)}
                            list="branch-names"
                        />
                        <button
                            type="button"
                            className="basic"
                            disabled={!url.trim() || loading}
                            onClick={() => void fetchBranches()}
                        >
                            {loading ? <LoaderCircle className="spin" /> : 'List branches'}
                        </button>
                    </div>
                    <datalist id="branch-names">
                        {branches.map((name) => (
                            <option value={name} key={name} />
                        ))}
                    </datalist>
                    {branches.length > 0 && (
                        <select
                            aria-label="Available branches"
                            value={branch}
                            onChange={(event) => setBranch(event.target.value)}
                        >
                            {branches.map((name) => (
                                <option key={name}>{name}</option>
                            ))}
                        </select>
                    )}
                </div>
            )}
            {error && (
                <p role="alert" className="error">
                    {error}
                </p>
            )}
        </form>
    );
}
