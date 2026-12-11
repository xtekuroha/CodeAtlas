import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

function offlineShell(): Plugin {
    return {
        name: 'codeatlas-offline-shell',
        apply: 'build',
        async generateBundle(_options, bundle) {
            const paths = Object.keys(bundle).sort();
            const publicAssets = ['atlas.svg', 'example-map.webp', 'example-map-dark.webp'];
            const shell = [
                'index.html',
                ...publicAssets,
                ...paths.filter((path) => /^assets\/index-[^/]+\.(js|css)$/.test(path)),
            ];
            const template = await readFile(
                new URL('./scripts/offline-runtime.js', import.meta.url),
                'utf8',
            );
            // Public files are copied verbatim by Vite, so their filenames alone cannot identify a release.
            const fingerprint = createHash('sha256').update(paths.join('\n')).update(template);
            const shellSources = ['index.html', ...publicAssets.map((path) => 'public/' + path)];
            const contents = await Promise.all(
                shellSources.map((path) => readFile(new URL(path, import.meta.url))),
            );

            for (const content of contents) {
                fingerprint.update(content);
            }

            const version = fingerprint.digest('hex').slice(0, 14);

            this.emitFile({
                type: 'asset',
                fileName: 'service-worker.js',
                source: template
                    .replace('__BUILD_ID__', version)
                    .replace(/\[\s*['"]__SHELL_FILES__['"],?\s*\]/, JSON.stringify(shell)),
            });
        },
    };
}

export default defineConfig({
    base: './',
    plugins: [react(), tailwind(), offlineShell()],
    worker: { format: 'es' },
});
