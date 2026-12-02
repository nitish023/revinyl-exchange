/**
 * Price alerts (Part 20): "tell me when a VG+ copy is listed at $40 or less", or "when
 * someone wants my NM copy for $60 or more". The form sits on a pressing's page; the list
 * of your alerts is there too and in the Listening Room. Spec:
 * docs/parts/part-20-price-alerts.md.
 */
import { alertText, createAlertSchema } from '../../../shared/index.js';
import { h, replaceChildren } from '../dom.js';
import { api, isAbortError } from '../lib/api.js';
import { errorsFromUnknown } from '../lib/forms.js';
import { releasePath } from '../lib/records.js';
import { actionButton } from './actionButton.js';
import { gradeOptions, priceInput } from './adForms.js';
import { couponForm } from './couponForm.js';

const KINDS = [
  {
    value: 'for_sale',
    label: 'A copy is for sale at or under my price',
    grade: 'Lowest grade I’d buy',
  },
  { value: 'wanted', label: 'Someone wants it at or over my price', grade: 'The grade of my copy' },
];

const STATUS_TEXT = { triggered: 'Went off', cancelled: 'Removed' };

/**
 * One line per alert: what it watches for, and Remove while it's active.
 * @param {object[]} alerts from GET /api/alerts
 * @param {{ showRecord: boolean, onChange: (message: string) => void }} options
 */
export function alertList(alerts, { showRecord, onChange }) {
  if (alerts.length === 0) return h('p', { class: 'room-none' }, 'No price alerts yet.');
  return h(
    'ul',
    { class: 'alert-list' },
    alerts.map((alert) =>
      h(
        'li',
        { class: `alert-item is-${alert.status}` },
        h(
          'span',
          {},
          showRecord
            ? [h('a', { href: releasePath(alert.release.id) }, alert.release.title), ': ']
            : null,
          `${alertText(alert)}.`,
        ),
        alert.status === 'active'
          ? actionButton({
              label: 'Remove',
              run: () => api.cancelAlert(alert.id),
              done: 'Alert removed.',
              onDone: onChange,
            })
          : h('span', { class: 'alert-status' }, STATUS_TEXT[alert.status]),
      ),
    ),
  );
}

/**
 * The alert form and your alerts for one pressing.
 * @param {{ release: { id: number, title: string }, user: () => object | null,
 *   signal: AbortSignal }} options
 */
export function priceAlertsSection({ release, user, signal }) {
  const list = h('div', { class: 'alert-mine' });
  const status = h('p', { class: 'coupon-flash', role: 'status' });
  const body = h('div');

  async function loadList(message = '') {
    if (!user()) return;
    try {
      const { alerts } = await api.alerts(release.id, signal);
      if (signal.aborted) return;
      replaceChildren(
        list,
        alertList(alerts, { showRecord: false, onChange: (text) => void loadList(text) }),
      );
      status.textContent = message;
    } catch (error) {
      if (isAbortError(error) || signal.aborted) return;
      status.textContent = errorsFromUnknown(error).message ?? 'We couldn’t load your alerts.';
    }
  }

  function form() {
    const kind = h(
      'div',
      { class: 'choice-list' },
      KINDS.map((option, index) =>
        h(
          'label',
          { class: 'choice' },
          h('input', {
            type: 'radio',
            name: 'alert-kind',
            value: option.value,
            checked: index === 0 ? true : null,
          }),
          ` ${option.label}`,
        ),
      ),
    );
    // Read the property, not :checked, which some DOMs match on the attribute.
    const chosenKind = () =>
      [...kind.querySelectorAll('input')].find((radio) => radio.checked)?.value;
    const grade = h('select', { class: 'input' }, gradeOptions());
    grade.value = '6';
    const price = priceInput();
    const coupon = couponForm({
      id: 'alert',
      title: 'Price alert',
      intro: `We’ll tell you once, here and in your Notices, the moment an ad for ${release.title} matches.`,
      fields: [
        { name: 'kind', label: 'Tell me when', control: kind, group: true },
        { name: 'grade', label: 'Grade', control: grade, hint: KINDS[0].grade },
        { name: 'price', label: 'Price ($)', control: price },
      ],
      submitLabel: 'Set alert',
      schema: createAlertSchema,
      collect: () => ({
        releaseId: release.id,
        kind: chosenKind(),
        grade: Number(grade.value),
        price: price.value,
      }),
      onSubmit: async (values) => {
        const { alert } = await api.createAlert(values);
        price.value = '';
        await loadList();
        return alert.status === 'triggered'
          ? 'There’s already an ad like that: it’s in your Notices.'
          : 'Alert set. We’ll tell you when it happens.';
      },
    });
    // The grade means a different thing for each kind; say which.
    const hint = coupon.element
      .querySelector('#alert-grade')
      .parentElement.querySelector('.field-hint');
    kind.addEventListener('change', () => {
      const chosen = KINDS.find((option) => option.value === chosenKind());
      hint.textContent = chosen.grade;
    });
    return coupon.element;
  }

  function render() {
    if (!user()) {
      replaceChildren(
        body,
        h(
          'p',
          { class: 'room-none' },
          h('a', { href: `/login?next=${encodeURIComponent(releasePath(release.id))}` }, 'Log in'),
          ' to set a price alert on this pressing.',
        ),
      );
      return;
    }
    replaceChildren(body, form(), h('h3', { class: 'label' }, 'Your alerts here'), status, list);
    void loadList();
  }

  render();
  const element = h(
    'section',
    { class: 'appraisal price-alerts', 'aria-labelledby': 'alerts-title' },
    h(
      'div',
      { class: 'section-head section-head--small' },
      h('h2', { id: 'alerts-title' }, 'Price alerts'),
      h('p', {}, 'Let the market come to you'),
    ),
    body,
  );
  return { element, rerender: render, refresh: () => void loadList() };
}

/**
 * "Your price alerts" in the Listening Room: every pressing's, with Remove.
 * @param {{ signal: AbortSignal }} options the page's signal
 */
export function roomAlertsSection({ signal }) {
  const body = h(
    'div',
    {},
    h('p', { class: 'room-none', role: 'status' }, 'Checking your alerts…'),
  );
  const status = h('p', { class: 'coupon-flash', role: 'status' });

  async function load(message = '') {
    try {
      const { alerts } = await api.alerts(undefined, signal);
      if (signal.aborted) return;
      replaceChildren(
        body,
        alertList(alerts, { showRecord: true, onChange: (text) => void load(text) }),
      );
      status.textContent = message;
    } catch (error) {
      if (isAbortError(error) || signal.aborted) return;
      status.textContent = errorsFromUnknown(error).message ?? 'We couldn’t load your alerts.';
    }
  }
  void load();

  return h(
    'section',
    { class: 'room-alerts', 'aria-labelledby': 'room-alerts-title' },
    h(
      'div',
      { class: 'section-head section-head--small' },
      h('h2', { id: 'room-alerts-title' }, 'Your price alerts'),
      h('p', {}, h('a', { href: '/notices' }, 'What they found →')),
    ),
    status,
    body,
  );
}
