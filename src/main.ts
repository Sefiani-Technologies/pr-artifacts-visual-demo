import { pricingCard } from './pricing-card';
import { plans } from './plans';

const app = document.querySelector<HTMLElement>('#app')!;
app.style.cssText = 'display:flex;gap:24px;align-items:flex-start;padding-top:12px';
for (const plan of plans) app.append(pricingCard(plan));
