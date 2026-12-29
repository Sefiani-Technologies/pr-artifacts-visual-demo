import './pricing-card.css';

export interface Plan {
  name: string;
  price: number;
  period: string;
  features: string[];
  featured?: boolean;
  cta?: string;
}

/** Builds one pricing card. Plain DOM, no framework. */
export function pricingCard(plan: Plan): HTMLElement {
  const card = document.createElement('article');
  card.className = plan.featured ? 'card card--featured' : 'card';
  card.setAttribute('aria-label', `${plan.name} plan`);

  const badge = plan.featured ? '<span class="card__badge">Most popular</span>' : '';
  const items = plan.features.map((f) => `<li>${f}</li>`).join('');

  card.innerHTML = `
    ${badge}
    <h2 class="card__name">${plan.name}</h2>
    <p class="card__price"><span class="card__amount">€${plan.price}</span><span class="card__period">/${plan.period}</span></p>
    <ul class="card__features">${items}</ul>
    <button class="card__cta" type="button">${plan.cta ?? 'Choose plan'}</button>
  `;
  return card;
}
