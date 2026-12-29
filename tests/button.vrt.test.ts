import { beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { button, buttonSheet, variants } from '../src/button';

function mount(el: HTMLElement) {
  const frame = document.createElement('div');
  frame.setAttribute('data-testid', 'frame');
  frame.style.cssText = 'display:inline-block;padding:16px;background:#eff0ee';
  frame.append(el);
  document.body.append(frame);
  return page.getByTestId('frame');
}

// The buttons use a bundled web font. Wait for it, or the screenshot catches the fallback.
async function fontsLoaded() {
  await Promise.all([document.fonts.load('13px "Commit Mono"'), document.fonts.load('12px "Commit Mono"')]);
  await document.fonts.ready;
}

beforeEach(() => {
  document.body.replaceChildren();
});

test('button: every variant and state', async () => {
  const frame = mount(buttonSheet());
  await fontsLoaded();
  await expect(frame).toMatchScreenshot('button-sheet');
});

for (const variant of variants) {
  test(`button: ${variant}`, async () => {
    const frame = mount(button({ label: 'Save changes', variant }));
    await fontsLoaded();
    await expect(frame).toMatchScreenshot(`button-${variant}`);
  });
}
