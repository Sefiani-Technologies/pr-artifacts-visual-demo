import { beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { button, buttonSheet, variants } from '../src/button';

function mount(el: HTMLElement) {
  const frame = document.createElement('div');
  frame.setAttribute('data-testid', 'frame');
  frame.style.cssText = 'display:inline-block;padding:16px;background:#fff';
  frame.append(el);
  document.body.append(frame);
  return page.getByTestId('frame');
}

beforeEach(() => {
  document.body.replaceChildren();
});

test('button: every variant and state', async () => {
  const frame = mount(buttonSheet());
  await document.fonts.ready;
  await expect(frame).toMatchScreenshot('button-sheet');
});

for (const variant of variants) {
  test(`button: ${variant}`, async () => {
    const frame = mount(button({ label: 'Save changes', variant }));
    await document.fonts.ready;
    await expect(frame).toMatchScreenshot(`button-${variant}`);
  });
}
