import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'vrt',
          include: ['tests/**/*.vrt.test.ts'],
          browser: {
            enabled: true,
            // Screenshots at two device pixels per CSS pixel, so small changes stay sharp in the report.
            provider: playwright({ contextOptions: { deviceScaleFactor: 2 } }),
            headless: true,
            instances: [{ browser: 'chromium', viewport: { width: 800, height: 600 } }],
          },
        },
      },
    ],
  },
});
