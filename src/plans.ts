import type { Plan } from './pricing-card';

export const plans: Plan[] = [
  { name: 'Starter', price: 9, period: 'month', features: ['1 project', 'Community support', '1 GB storage'] },
  { name: 'Team', price: 29, period: 'month', features: ['Unlimited projects', 'Priority support', '50 GB storage'], featured: true, cta: 'Start free trial' },
];
