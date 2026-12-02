// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../lib/api.js';
import { priceAlertsSection } from './priceAlerts.js';

vi.mock('../lib/api.js', async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, api: { alerts: vi.fn(), createAlert: vi.fn(), cancelAlert: vi.fn() } };
});

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const release = { id: 249504, title: 'Never Gonna Give You Up' };
const alert = (id, overrides = {}) => ({
  id,
  release: { id: 249504, title: release.title, artist: 'Rick Astley' },
  kind: 'for_sale',
  price: '40.00',
  grade: 6,
  status: 'active',
  createdAt: '2026-12-01T12:00:00.000Z',
  closedAt: null,
  orderId: null,
  ...overrides,
});

function render(user = { id: 1 }) {
  const section = priceAlertsSection({
    release,
    user: () => user,
    signal: new AbortController().signal,
  });
  document.body.replaceChildren(section.element);
  return section;
}
const items = () => [...document.querySelectorAll('.alert-item')].map((li) => li.textContent);
const form = () => document.querySelector('form');

beforeEach(() => {
  vi.clearAllMocks();
  api.alerts.mockResolvedValue({ alerts: [] });
});

describe('price alerts on a pressing', () => {
  it('asks you to log in when you aren’t', () => {
    render(null);
    expect(document.body.textContent).toContain('Log in to set a price alert');
    expect(form()).toBeNull();
    expect(document.querySelector('a').getAttribute('href')).toBe(
      '/login?next=%2Frelease%2F249504',
    );
  });

  it('lists your alerts here, with Remove only on active ones', async () => {
    api.alerts.mockResolvedValue({
      alerts: [
        alert(2),
        alert(1, { kind: 'wanted', price: '60.00', grade: 7, status: 'triggered' }),
      ],
    });
    render();
    await settle();
    expect(api.alerts).toHaveBeenCalledWith(249504, expect.any(AbortSignal));
    expect(items()).toEqual([
      'A VG+ or better copy listed at $40.00 or less.Remove',
      'Someone wanting a NM copy for $60.00 or more.Went off',
    ]);
  });

  it('checks the price in the browser, then sets the alert and says what happened', async () => {
    render();
    await settle();
    form().querySelector('#alert-price').value = 'lots';
    form().dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(api.createAlert).not.toHaveBeenCalled();
    expect(form().querySelector('#alert-price-feedback').textContent).toBe(
      'Enter a price like 40.50',
    );

    api.createAlert.mockResolvedValue({ alert: alert(3, { status: 'triggered', orderId: 9 }) });
    form().querySelector('input[value=wanted]').click();
    form().querySelector('#alert-grade').value = '7';
    form().querySelector('#alert-price').value = '55';
    form().dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(api.createAlert).toHaveBeenCalledWith({
      releaseId: 249504,
      kind: 'wanted',
      grade: 7,
      price: '55',
    });
    expect(form().querySelector('.coupon-done').textContent).toBe(
      'There’s already an ad like that: it’s in your Notices.',
    );
  });

  it('says what the grade means for each kind of alert', async () => {
    render();
    const hint = () =>
      form().querySelector('#alert-grade').parentElement.querySelector('.field-hint');
    expect(hint().textContent).toBe('Lowest grade I’d buy');
    form().querySelector('input[value=wanted]').click();
    expect(hint().textContent).toBe('The grade of my copy');
  });

  it('removes an alert and reloads the list', async () => {
    api.alerts
      .mockResolvedValueOnce({ alerts: [alert(2)] })
      .mockResolvedValueOnce({ alerts: [alert(2, { status: 'cancelled' })] });
    api.cancelAlert.mockResolvedValue(null);
    render();
    await settle();
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Remove').click();
    await settle();
    expect(api.cancelAlert).toHaveBeenCalledWith(2);
    expect(items()).toEqual(['A VG+ or better copy listed at $40.00 or less.Removed']);
  });
});
