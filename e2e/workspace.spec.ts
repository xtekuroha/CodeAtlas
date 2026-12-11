import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, type Page, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

const example: Record<string, string> = {
    'package.json': '{"name":"example","private":true}',
    'ui/start.ts':
        Array(51).fill('// Intro').join('\n') +
        "\nimport { render } from '../model/view';\nexport const start = () => render();",
    'model/view.ts': "import { start } from '../ui/start';\nexport function render() { return start; }",
    'docs/guide.md': '# Local notes',
};

function archive(name: string, sources: Record<string, string>) {
    const entries = Object.fromEntries(
        Object.entries(sources).map(([path, source]) => [path, strToU8(source)]),
    );

    return { name: name + '.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(entries)) };
}

async function ready(page: Page): Promise<void> {
    await expect(page.locator('.atlas-graph[data-layout-ms]')).toBeVisible({ timeout: 25_000 });
}

async function selectFile(page: Page, path: string): Promise<void> {
    await page.getByRole('button', { name: 'Find file' }).click();
    const search = page.getByLabel('Search all project files');

    await search.fill(path);
    await search.press('Enter');
    await expect(page.locator('.file-head')).toContainText(path);
}

test('follows a cycle, a directed path and evidence beyond the first source viewport', async ({
    page,
}) => {
    const errors: string[] = [];

    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/');
    await page.getByLabel('Project ZIP').setInputFiles(archive('evidence', example));
    await ready(page);
    await page.getByRole('button', { name: 'Dependencies', exact: true }).click();
    await ready(page);
    await selectFile(page, 'ui/start.ts');
    await page.getByRole('button', { name: 'Focus view', exact: true }).click();
    await expect(page.locator('.atlas-graph')).toHaveAttribute('data-graph-mode', 'focus');
    await page.getByRole('button', { name: 'Trace path' }).click();
    await page.getByLabel('Destination file').selectOption('model/view.ts');
    await expect(page.locator('.map-path-list li')).toHaveCount(2);
    await page.getByLabel('Close route').click();
    await page.getByRole('button', { name: 'Cycles', exact: true }).click();
    await ready(page);
    await expect(page.locator('.atlas-graph')).toHaveAttribute('data-graph-mode', 'cycles');
    await page.locator('[data-map-edge]').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Connection evidence')).toBeVisible();
    await page.getByTitle('Inspect source line').first().click();
    await expect(page.locator('.code-line.highlighted')).toContainText('import');
    await selectFile(page, 'ui/start.ts');
    await page.locator('.inspector .expression').first().click();
    await expect(page.locator('.code-line.highlighted')).toHaveAttribute('data-source-line', '52');
    await expect(page.locator('.code-line.highlighted')).toContainText('../model/view');
    expect(errors).toEqual([]);
});

test('opens a folder, reloads offline, reopens a saved snapshot and parses another local project', async ({
    page,
    context,
}, testInfo) => {
    await page.goto('/');
    await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    const directory = testInfo.outputPath('my-project');

    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'main.py'), 'from helper import value\nprint(value)\n');
    await writeFile(join(directory, 'helper.py'), 'value = 1\n');
    await page.getByLabel('Keep a copy in Recent projects').check();
    await page.getByLabel('Project folder').setInputFiles(directory);
    await ready(page);
    await expect(page.locator('.status')).toContainText('2 files');
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await expect(page.locator('.recent-projects')).toContainText('my-project');
    await page.getByLabel('Project ZIP').setInputFiles(archive('warmup', { 'hello.py': 'print(1)' }));
    await ready(page);
    await context.setOffline(true);
    await page.reload();
    await page.getByRole('button', { name: /my-project/ }).click();
    await ready(page);
    await expect(page.locator('.status')).toContainText('Cached snapshot');
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await page
        .getByLabel('Project ZIP')
        .setInputFiles(archive('offline', { 'main.py': 'import local', 'local.py': 'value=7' }));
    await ready(page);
    await expect(page.locator('.status')).toContainText('1 dependency record');
});
test('cancels a pending GitHub import and starts a different project', async ({ page }) => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });

    await page.route('https://api.github.com/**', async (route) => {
        await pending;
        await route.abort().catch(() => {});
    });
    try {
        await page.goto('/');
        await page.getByLabel('GitHub repository').fill('https://github.com/example/project');
        await page.getByRole('button', { name: 'Open repository' }).click();
        await page.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);
        await page.getByRole('button', { name: 'Small example' }).click();
        await ready(page);
    } finally {
        release();
    }
});
test('offers language levels and fits library and map on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 820 });
    await page.goto('/');
    await page.getByTitle('Language support').click();
    await expect(page.getByRole('dialog')).toContainText('Objective-C');
    await page.getByLabel('Close dialog').click();
    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await page.getByRole('button', { name: 'Explore CodeAtlas', exact: true }).click();
    await ready(page);
    await expect(page.locator('.app')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Show explorer' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('interrupts active parser work and keeps the library usable', async ({ page }) => {
    const files: Record<string, string> = {};
    const declarations = Array.from(
        { length: 75 },
        (_, index) => 'export function value' + index + '() { return ' + index + '; }',
    ).join('\n');

    for (let index = 0; index < 950; index++) {
        files['src/module' + index + '.ts'] = declarations;
    }

    await page.goto('/');
    await page.getByLabel('Project ZIP').setInputFiles(archive('large', files));
    await expect(page.getByText('Parsing source files')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Project library' })).toBeVisible();
    await page.getByLabel('Project ZIP').setInputFiles(archive('small', { 'readme.md': '# recovered' }));
    await ready(page);
    await expect(page.locator('.status')).toContainText('1 file');
});
