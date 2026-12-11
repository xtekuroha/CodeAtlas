import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './e2e',
    timeout: 45_000,
    retries: 0,
    use: {
        baseURL: 'http://127.0.0.1:4175',
        channel: process.env.CHROMIUM_CHANNEL || 'chromium',
        viewport: { width: 1440, height: 900 },
    },
    webServer: {
        command: 'npm run preview -- --host 127.0.0.1 --port 4175 --strictPort',
        url: 'http://127.0.0.1:4175',
        reuseExistingServer: !process.env.CI,
    },
});
