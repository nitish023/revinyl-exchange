/**
 * Price alerts and notices (Part 20), shared by the forms and the server. Spec:
 * docs/parts/part-20-price-alerts.md.
 *
 * A price alert watches one pressing for one thing, once:
 *   for_sale  "tell me when a copy of grade X or better is listed at or under $Y"  (buying)
 *   wanted    "tell me when someone wants a grade X copy for $Y or more"           (selling)
 * The first matching ad, including one already up when the alert is set, triggers it and
 * sends a notice, live if you're on the site.
 */
import { z } from 'zod';
import { gradeByRank } from './grades.js';
import {
  blankAsMissing,
  gradeRankSchema,
  idSchema,
  priceTextSchema,
  textIdSchema,
} from './orders.js';

export const ALERT_KINDS = Object.freeze(['for_sale', 'wanted']);
/** Active alerts one trader may keep, so nobody can make every market change expensive. */
export const MAX_ACTIVE_ALERTS = 20;

/** POST /api/alerts. `price` is typed dollars and comes out in cents. */
export const createAlertSchema = z.object({
  releaseId: idSchema('Pick a pressing'),
  kind: z.enum(ALERT_KINDS, { error: 'Pick what to watch for' }),
  price: priceTextSchema('Enter a price like 40.00'),
  grade: gradeRankSchema('Grade', 'Pick a grade'),
});

/** GET /api/alerts?releaseId= */
export const alertsQuerySchema = z.object({
  releaseId: z.preprocess(
    blankAsMissing,
    textIdSchema('Release ID must be a positive whole number').optional(),
  ),
});

/** POST /api/notices/read { upTo }: everything up to and including that notice is read. */
export const readNoticesSchema = z.object({
  upTo: idSchema('Say which notices you’ve read'),
});

const codeOf = (grade) => gradeByRank(grade)?.code ?? '';

/**
 * What an alert watches for, in a sentence.
 * @param {{ kind: string, price: string, grade: number }} alert
 */
export function alertText(alert) {
  return alert.kind === 'for_sale'
    ? `A ${codeOf(alert.grade)} or better copy listed at $${alert.price} or less`
    : `Someone wanting a ${codeOf(alert.grade)} copy for $${alert.price} or more`;
}

/**
 * What a notice says.
 * @param {{ alertKind: string, price: string, grade: number,
 *   release: { title: string, artist: string } }} notice
 */
export function noticeText(notice) {
  const record = `${notice.release.artist}, ${notice.release.title}`;
  return notice.alertKind === 'for_sale'
    ? `Price alert: a ${codeOf(notice.grade)} copy of ${record} is for sale at $${notice.price}.`
    : `Price alert: someone wants ${record} in ${codeOf(notice.grade)} or better, for $${notice.price}.`;
}
