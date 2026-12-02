import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GRADE_STEP, fitFairValue, pooledGradeStep } from './fairValue.js';
import { normal, seededRandom } from './stats.js';

const NOW = Date.UTC(2026, 10, 20);
const DAY = 86_400_000;
const VG_PLUS = 6;
const at = (grade, fair) => fair.grades.find((row) => row.grade === grade);

/** Sales drawn from ln(price) = ln(level) + step*(grade - 6) + noise, spread over `days`. */
function simulate({ count, level, step, noise, seed, days = 60, grades = [3, 4, 5, 6, 7, 8] }) {
  const random = seededRandom(seed);
  return Array.from({ length: count }, (_, id) => {
    const grade = grades[Math.floor(random() * grades.length)];
    const price = Math.exp(Math.log(level) + step * (grade - VG_PLUS) + noise * normal(random));
    return {
      id,
      grade,
      priceCents: Math.max(100, Math.round(price)),
      at: NOW - random() * days * DAY,
    };
  });
}

describe('fitFairValue', () => {
  it('has nothing to say about a pressing that has never sold', () => {
    expect(fitFairValue([], { now: NOW })).toBeNull();
  });

  it('recovers the price level and the grade premium from enough sales', () => {
    const sales = simulate({ count: 120, level: 4000, step: 0.25, noise: 0.1, seed: 1 });
    const fair = fitFairValue(sales, { now: NOW });
    expect(fair.gradeStep).toBeGreaterThan(0.2);
    expect(fair.gradeStep).toBeLessThan(0.3);
    expect(at(VG_PLUS, fair).fairCents).toBeGreaterThan(3600);
    expect(at(VG_PLUS, fair).fairCents).toBeLessThan(4400);
    // Clean normal noise: at most the odd 3.5-sigma draw is set aside (here one, at -3.4).
    expect(fair.outliers.length).toBeLessThanOrEqual(2);
  });

  it('its 80% ranges hold about 80% of new sales', () => {
    const fair = fitFairValue(
      simulate({ count: 80, level: 2500, step: 0.2, noise: 0.15, seed: 2 }),
      {
        now: NOW,
      },
    );
    const fresh = simulate({ count: 4000, level: 2500, step: 0.2, noise: 0.15, seed: 3, days: 0 });
    const inside = fresh.filter((sale) => {
      const row = at(sale.grade, fair);
      return sale.priceCents >= row.lowCents && sale.priceCents <= row.highCents;
    }).length;
    expect(inside / fresh.length).toBeGreaterThan(0.72);
    expect(inside / fresh.length).toBeLessThan(0.9);
  });

  it('from one sale, prices every grade with the market’s premium, and is less sure further away', () => {
    const fair = fitFairValue([{ grade: VG_PLUS, priceCents: 3000, at: NOW }], {
      now: NOW,
      priorStep: Math.log(1.3),
    });
    expect(at(VG_PLUS, fair).fairCents).toBe(3000);
    expect(at(7, fair).fairCents).toBe(3900); // +30%
    const width = (grade) => at(grade, fair).highCents / at(grade, fair).lowCents;
    expect(width(VG_PLUS)).toBeLessThan(width(8));
    expect(width(8)).toBeLessThan(width(1) * 1.0001);
    expect(at(VG_PLUS, fair).sales).toBe(1);
    expect(at(7, fair).sales).toBe(0);
  });

  it('sets aside a wild sale instead of letting it drag fair value', () => {
    const sales = [
      ...[3900, 4000, 4100, 3950, 4050, 4000, 3980, 4020].map((priceCents, id) => ({
        id,
        grade: VG_PLUS,
        priceCents,
        at: NOW - id * DAY,
      })),
      { id: 99, grade: VG_PLUS, priceCents: 40_000, at: NOW },
    ];
    const fair = fitFairValue(sales, { now: NOW });
    expect(fair.outliers.map((sale) => sale.id)).toEqual([99]);
    expect(fair.salesUsed).toBe(8);
    expect(at(VG_PLUS, fair).fairCents).toBeGreaterThan(3950);
    expect(at(VG_PLUS, fair).fairCents).toBeLessThan(4050);
  });

  // The tests below came from mutation testing (Part 9): each pins down a piece of the math
  // that a deliberate mistake used to slip past.

  it('fits the line that makes the weighted error plus the pull to the prior smallest', () => {
    // Dear records, so reading a back from a price rounded to the cent loses almost nothing.
    const sales = [
      { grade: 4, priceCents: 220_000, at: NOW },
      { grade: 6, priceCents: 350_000, at: NOW - 10 * DAY },
      { grade: 7, priceCents: 410_000, at: NOW - 40 * DAY },
      { grade: 8, priceCents: 630_000, at: NOW - 5 * DAY },
    ];
    const priorStep = 0.2;
    const fair = fitFairValue(sales, { now: NOW, priorStep });
    const a = Math.log(at(VG_PLUS, fair).fairCents);
    const b = fair.gradeStep;
    // What the fit minimises: each sale's squared miss, weighted by age, plus 2 sales' worth
    // of pull of b towards the market's premium.
    const cost = (a0, b0) =>
      sales.reduce((sum, sale) => {
        const w = 0.5 ** ((NOW - sale.at) / DAY / 30);
        return sum + w * (Math.log(sale.priceCents) - a0 - b0 * (sale.grade - VG_PLUS)) ** 2;
      }, 0) +
      2 * (b0 - priorStep) ** 2;
    for (const [da, db] of [
      [0.001, 0],
      [-0.001, 0],
      [0, 0.001],
      [0, -0.001],
    ]) {
      expect(cost(a + da, b + db)).toBeGreaterThan(cost(a, b));
    }
  });

  it('when better copies sold for less, prices every grade at the (weighted) average', () => {
    const sales = [
      { grade: 5, priceCents: 5000, at: NOW },
      { grade: 7, priceCents: 3000, at: NOW },
    ];
    const fair = fitFairValue(sales, { now: NOW, priorStep: 0 });
    expect(fair.gradeStep).toBe(0);
    // e^((ln 50 + ln 30) / 2) = √1500 = $38.73, for every grade.
    expect(new Set(fair.grades.map((row) => row.fairCents))).toEqual(new Set([3873]));
  });

  it('is surest at the grades that actually sold', () => {
    const sales = [8, 8, 8, 8, 8].map((grade, i) => ({
      grade,
      priceCents: 6000 + i * 50,
      at: NOW,
    }));
    const fair = fitFairValue(sales, { now: NOW });
    const width = (grade) => Math.log(at(grade, fair).highCents / at(grade, fair).lowCents);
    expect(width(8)).toBeLessThan(width(6));
    expect(width(6)).toBeLessThan(width(4));
  });

  it('blends the spread it sees with a prior spread of 30%, by how much it has seen', () => {
    // Five identical sales today: no scatter at all, so the spread is the prior's alone,
    // shrunk by the evidence: sqrt(2 × 0.3² / (2 + 5 − 1)).
    const sales = Array.from({ length: 5 }, () => ({ grade: 6, priceCents: 4000, at: NOW }));
    expect(fitFairValue(sales, { now: NOW }).sigma).toBeCloseTo(Math.sqrt(0.18 / 6), 10);
  });

  it('looks for outliers from four sales on, measured against the line, not the average', () => {
    const line = (grade) => Math.round(4000 * 1.3 ** (grade - VG_PLUS));
    const onTheLine = [4, 5, 7, 8].map((grade) => ({ grade, priceCents: line(grade), at: NOW }));
    const wild = { id: 99, grade: 6, priceCents: 12_000, at: NOW };
    // Three sales can't say what's typical: nothing is set aside.
    expect(fitFairValue([...onTheLine.slice(0, 2), wild], { now: NOW }).outliers).toEqual([]);
    // Four can: the $120 sale is three times the line and goes, though cheap and dear grades
    // sold for less and more than it.
    const four = fitFairValue([...onTheLine.slice(0, 3), wild], { now: NOW });
    expect(four.outliers).toEqual([wild]);
    expect(four.salesUsed).toBe(3);
    const five = fitFairValue([...onTheLine, wild], { now: NOW });
    expect(five.outliers).toEqual([wild]);
    expect(at(VG_PLUS, five).fairCents).toBeCloseTo(4000, -2);
  });

  it('keeps every sale when none is out of line', () => {
    const sales = [4, 5, 6, 7, 8].map((grade) => ({
      grade,
      priceCents: Math.round(4000 * 1.3 ** (grade - VG_PLUS)),
      at: NOW,
    }));
    const fair = fitFairValue(sales, { now: NOW });
    expect(fair.outliers).toEqual([]);
    expect(fair.salesUsed).toBe(5);
  });

  it('listens to recent sales more than old ones (30-day half-life)', () => {
    const sales = [
      ...[0, 1, 2].map((i) => ({ grade: VG_PLUS, priceCents: 2000, at: NOW - (120 + i) * DAY })),
      ...[0, 1, 2].map((i) => ({ grade: VG_PLUS, priceCents: 4000, at: NOW - i * DAY })),
    ];
    const fair = at(VG_PLUS, fitFairValue(sales, { now: NOW })).fairCents;
    expect(fair).toBeGreaterThan(3700); // a plain average would say about $28
  });

  it('never prices a better grade below a worse one, whatever the sales', () => {
    const sale = fc.record({
      grade: fc.integer({ min: 1, max: 8 }),
      priceCents: fc.integer({ min: 100, max: 1_000_000 }),
      ageDays: fc.integer({ min: 0, max: 365 }),
    });
    fc.assert(
      fc.property(fc.array(sale, { minLength: 1, maxLength: 30 }), (raw) => {
        const fair = fitFairValue(
          raw.map((s) => ({ ...s, at: NOW - s.ageDays * DAY })),
          { now: NOW },
        );
        for (let i = 1; i < fair.grades.length; i += 1) {
          expect(fair.grades[i].fairCents).toBeGreaterThanOrEqual(fair.grades[i - 1].fairCents);
        }
        for (const row of fair.grades) {
          expect(row.lowCents).toBeLessThanOrEqual(row.fairCents);
          expect(row.highCents).toBeGreaterThanOrEqual(row.fairCents);
        }
      }),
    );
  });
});

describe('pooledGradeStep', () => {
  it('learns the premium across pressings with very different price levels', () => {
    const byRelease = new Map(
      [500, 4000, 30_000].map((level, i) => [
        i,
        simulate({ count: 40, level, step: 0.35, noise: 0.1, seed: 10 + i }),
      ]),
    );
    const step = pooledGradeStep(byRelease);
    expect(step).toBeGreaterThan(0.3);
    expect(step).toBeLessThan(0.4);
  });

  it('learns from a pressing with just two sales, and ignores single sales', () => {
    const two = new Map([
      [
        1,
        [
          { grade: 5, priceCents: 3000, at: NOW },
          { grade: 7, priceCents: 6000, at: NOW },
        ],
      ],
    ]);
    // ln 2 per two grades is far above the default 30% a grade, so the estimate moves up.
    expect(pooledGradeStep(two)).toBeGreaterThan(DEFAULT_GRADE_STEP);
    const single = new Map([...two, [2, [{ grade: 8, priceCents: 100, at: NOW }]]]);
    expect(pooledGradeStep(single)).toBe(pooledGradeStep(two));
  });

  it('stays at the default with nothing to learn from', () => {
    expect(pooledGradeStep(new Map())).toBeCloseTo(DEFAULT_GRADE_STEP, 10);
    expect(pooledGradeStep(new Map([[1, [{ grade: 6, priceCents: 100, at: NOW }]]]))).toBeCloseTo(
      DEFAULT_GRADE_STEP,
      10,
    );
  });
});
