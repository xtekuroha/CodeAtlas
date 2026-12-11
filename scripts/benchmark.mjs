import { writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release, totalmem } from 'node:os';

import { chromium } from '@playwright/test';
import { preview } from 'vite';

const repositories = [
    ['pallets/itsdangerous', '672971d66a2ef9f85151e53283113f33d642dabd'],
    ['go-chi/chi', '7a71d40988a63728d8a700c0667325ed29fd3933'],
    ['benhoyt/inih', '79471727c425cd8007d6e45133bf7d60b168f020'],
    ['xtekuroha/HungryPeople', 'ee3479bf4eef410a42b7221317d22d405619018f'],
];

function median(values) {
    const ordered = [...values].sort((first, second) => first - second);

    return Number(ordered[Math.floor(ordered.length / 2)].toFixed(2));
}

async function measure(browser, origin, project, bytes) {
    const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        serviceWorkers: 'block',
    });

    try {
        const page = await context.newPage();

        await page.goto(origin);
        await page
            .getByLabel('Project ZIP')
            .setInputFiles({ name: project + '.zip', mimeType: 'application/zip', buffer: bytes });
        await page
            .locator('.atlas-graph[data-layout-ms], [role="alert"]')
            .first()
            .waitFor({ timeout: 90_000 });
        const problem = page.getByRole('alert');

        if (await problem.count()) {
            throw new Error(await problem.first().innerText());
        }

        const status = page.locator('.status');
        const stages = await status.evaluate((footer) => ({
            loadMs: Number(footer.dataset.loadMs),
            parseMs: Number(footer.dataset.parseMs),
            resolveMs: Number(footer.dataset.resolveMs),
            graphMs: Number(footer.dataset.graphMs),
            files: Number(footer.querySelectorAll('span')[0].textContent.replace(/[^\d]/g, '')),
            records: Number(footer.querySelectorAll('span')[1].textContent.replace(/[^\d]/g, '')),
        }));
        const layout = page.locator('.atlas-graph');

        return {
            ...stages,
            layoutMs: Number(await layout.getAttribute('data-layout-ms')),
            mapNodes: Number(await layout.getAttribute('data-graph-nodes')),
        };
    } finally {
        await context.close();
    }
}

const server = await preview({
    logLevel: 'error',
    preview: { host: '127.0.0.1', port: 0, open: false },
});
let browser;

try {
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;

    browser = await chromium.launch({ channel: process.env.CHROMIUM_CHANNEL || 'chromium' });
    const output = {
        date: new Date().toISOString(),
        platform: platform() + ' ' + release() + ' ' + arch(),
        cpu: cpus()[0].model,
        logicalProcessors: cpus().length,
        ramGiB: Number((totalmem() / 2 ** 30).toFixed(1)),
        node: process.version,
        browser: browser.version(),
        channel: process.env.CHROMIUM_CHANNEL || 'chromium',
        viewport: '1440x900',
        samplesPerProject: 3,
        method: 'One pinned ZIP download per repository. Three fresh browser contexts per archive, service workers disabled. Median per phase in milliseconds. Heap not measured.',
        projects: [],
    };

    for (const [repository, commit] of repositories) {
        const start = performance.now();
        const response = await fetch('https://codeload.github.com/' + repository + '/zip/' + commit, {
            signal: AbortSignal.timeout(90_000),
        });

        if (!response.ok) {
            throw new Error(repository + ' returned HTTP ' + response.status);
        }

        const bytes = Buffer.from(await response.arrayBuffer());
        const downloadMs = Number((performance.now() - start).toFixed(2));
        const runs = [];

        for (let index = 0; index < output.samplesPerProject; index++) {
            runs.push(await measure(browser, origin, repository.split('/')[1], bytes));
        }

        const { files, records, mapNodes } = runs[0];
        const phases = ['loadMs', 'parseMs', 'resolveMs', 'graphMs', 'layoutMs'];
        const medians = Object.fromEntries(
            phases.map((phase) => [phase, median(runs.map((run) => run[phase]))]),
        );
        const result = {
            repository,
            commit,
            archiveBytes: bytes.length,
            downloadMs,
            files,
            records,
            mapNodes,
            medians,
            runs,
        };

        output.projects.push(result);
        console.log(repository, JSON.stringify(medians), files + ' files');
    }

    const destination = process.argv[2] || 'docs/benchmarks.json';

    await writeFile(destination, JSON.stringify(output, null, 4) + '\n');
} finally {
    await browser?.close();
    await new Promise((resolve) => server.httpServer.close(resolve));
}
