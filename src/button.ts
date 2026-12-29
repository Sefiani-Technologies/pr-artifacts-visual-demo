import './button.css';

export type Variant = 'primary' | 'secondary' | 'ghost';

export interface ButtonOptions {
  label: string;
  variant?: Variant;
  size?: 'md' | 'sm';
  disabled?: boolean;
}

/** Builds one button. Plain DOM, no framework. */
export function button({ label, variant = 'primary', size = 'md', disabled = false }: ButtonOptions): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = ['btn', `btn--${variant}`, size === 'sm' ? 'btn--sm' : ''].filter(Boolean).join(' ');
  el.textContent = label;
  el.disabled = disabled;
  return el;
}

export const variants: Variant[] = ['primary', 'secondary', 'ghost'];

/** Every variant in every state, laid out as a grid. */
export function buttonSheet(): HTMLElement {
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  const rows: [string, Partial<ButtonOptions>][] = [
    ['Default', {}],
    ['Small', { size: 'sm' }],
    ['Disabled', { disabled: true }],
  ];
  for (const [name, options] of rows) {
    const label = document.createElement('span');
    label.textContent = name;
    sheet.append(label);
    for (const variant of variants) sheet.append(button({ label: 'Save changes', variant, ...options }));
  }
  return sheet;
}
