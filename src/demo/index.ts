import type { LoadedProject } from '../providers';

const exampleFiles = import.meta.glob<string>('./relay-console/**/*', {
    query: '?raw',
    import: 'default',
    eager: true,
});
const ownSource = import.meta.glob<string>(
    [
        '/src/**/*.{ts,tsx,css}',
        '!/src/demo/relay-console/**',
        '/tests/**/*.ts',
        '/package.json',
        '/tsconfig.json',
        '/vite.config.ts',
    ],
    { query: '?raw', import: 'default', eager: true },
);

export function getDemoProject(sample: 'codeatlas' | 'relay' = 'codeatlas'): LoadedProject {
    if (sample === 'relay') {
        const sources = Object.fromEntries(
            Object.entries(exampleFiles).map(([path, source]) => [
                path.slice('./relay-console/'.length),
                source,
            ]),
        );

        return { meta: { name: 'relay-console', branch: 'example', sha: 'bundled-relay-v2' }, sources };
    }

    const sources = Object.fromEntries(
        Object.entries(ownSource).map(([path, source]) => [path.slice(1), source]),
    );

    return { meta: { name: 'CodeAtlas', branch: 'bundled', sha: 'bundled-codeatlas-v2' }, sources };
}
