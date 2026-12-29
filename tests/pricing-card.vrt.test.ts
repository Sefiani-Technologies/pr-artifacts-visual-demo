import { beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { pricingCard } from '../src/pricing-card';
import { plans } from '../src/plans';

beforeEach(() => {
  document.body.replaceChildren();
});

for (const plan of plans) {
  test(`pricing card: ${plan.name}`, async () => {
    // Padding leaves room for the badge and the shadow, which sit outside the card box.
    const frame = document.createElement('div');
    frame.setAttribute('data-testid', 'frame');
    frame.style.cssText = 'display:inline-block;padding:24px';
    frame.append(pricingCard(plan));
    document.body.append(frame);
    await document.fonts.ready;

    await expect(page.getByTestId('frame')).toMatchScreenshot(`pricing-card-${plan.name.toLowerCase()}`);
  });
}
