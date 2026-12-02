/**
 * An outside market maker that trades only through the signed API (Part 21): the same
 * quoting rule as the house bots (Part 19, server/src/sim/marketMaker.js), but run as your
 * own program with your own key, the way a real trading firm connects to an exchange.
 *
 *   REVINYL_KEY_ID=rvk_... REVINYL_KEY_FILE=revinyl-rvk_....pem \
 *     npm run trader -- 249504            # quote VG+ on that pressing every 30 seconds
 *   npm run trader -- 249504 --grade 7 --once --url https://revinyl.onrender.com
 *
 * Each round, for each pressing: read fair value and its uncertainty, count the copies it
 * holds at the grade, work out a bid and an ask around fair value (fewer copies than it
 * likes: both higher; more: both lower), and replace its ads if the prices moved.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { formatCents, parseDollars } from '../../shared/orders.js';
import { quote } from '../../server/src/sim/marketMaker.js';
import { createTrader } from './client.js';

/** z for an 80% interval: the API gives fair value's 80% range; this turns it back into σ. */
const Z80 = 1.2816;

/**
 * One round of quoting on one pressing and grade. Returns what it did, for the log.
 * @param {ReturnType<typeof createTrader>} trader
 * @param {{ releaseId: number, grade: number }} target
 */
export async function quoteOnce(trader, { releaseId, grade }) {
  const [{ pricing }, { orders }, { copies }] = await Promise.all([
    trader.get(`/api/releases/${releaseId}/pricing`),
    trader.get(`/api/orders?status=open&releaseId=${releaseId}`),
    trader.get(`/api/crate?releaseId=${releaseId}`),
  ]);
  const row = pricing.fairValue?.grades.find((entry) => entry.grade === grade);
  if (!row) return [`${releaseId}: no fair value yet, nothing quoted`];
  const fairCents = parseDollars(row.fair);
  const sigma = Math.log(parseDollars(row.high) / parseDollars(row.low)) / (2 * Z80);
  const mine = copies.filter((copy) => copy.grade === grade && copy.status !== 'in_trade');
  const { bidCents, askCents } = quote({ fairCents, sigma, inventory: mine.length });

  const log = [];
  const myBid = orders.find((order) => order.side === 'bid' && order.minGrade === grade);
  if (myBid?.price !== formatCents(bidCents)) {
    if (myBid) await trader.delete(`/api/orders/${myBid.id}`);
    await trader.post('/api/orders', {
      side: 'bid',
      releaseId,
      price: formatCents(bidCents),
      minGrade: grade,
    });
    log.push(`${releaseId}: bid $${formatCents(bidCents)}`);
  }
  const listed = new Set(
    orders.filter((order) => order.side === 'ask').map((order) => order.copyId),
  );
  const myAsk = orders.find(
    (order) => order.side === 'ask' && mine.some((copy) => copy.id === order.copyId),
  );
  const spare = mine.find((copy) => copy.status === 'in_crate' && !listed.has(copy.id));
  if (myAsk?.price !== formatCents(askCents) && (myAsk || spare)) {
    if (myAsk) await trader.delete(`/api/orders/${myAsk.id}`);
    const copyId = myAsk?.copyId ?? spare.id;
    await trader.post('/api/orders', { side: 'ask', copyId, price: formatCents(askCents) });
    log.push(`${releaseId}: ask $${formatCents(askCents)}`);
  }
  return log.length ? log : [`${releaseId}: quotes unchanged`];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      grade: { type: 'string', default: '6' },
      once: { type: 'boolean', default: false },
      url: { type: 'string', default: process.env.REVINYL_URL ?? 'http://localhost:3000' },
      every: { type: 'string', default: '30' },
    },
  });
  const { REVINYL_KEY_ID: keyId, REVINYL_KEY_FILE: keyFile } = process.env;
  if (!keyId || !keyFile || positionals.length === 0) {
    console.error(
      'Usage: REVINYL_KEY_ID=rvk_... REVINYL_KEY_FILE=key.pem npm run trader -- <releaseId>...',
    );
    process.exit(1);
  }
  const trader = createTrader({
    baseUrl: values.url,
    keyId,
    privateKey: readFileSync(keyFile, 'utf8'),
  });
  const targets = positionals.map((id) => ({ releaseId: Number(id), grade: Number(values.grade) }));
  const round = async () => {
    for (const target of targets) {
      try {
        for (const line of await quoteOnce(trader, target)) console.log(`[trader] ${line}`);
      } catch (error) {
        console.error(`[trader] ${target.releaseId}: ${error.code ?? ''} ${error.message}`);
      }
    }
  };
  await round();
  if (!values.once) setInterval(round, Number(values.every) * 1000);
}
