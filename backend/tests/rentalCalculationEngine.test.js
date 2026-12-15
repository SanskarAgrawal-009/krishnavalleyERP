import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  RentalValidationError,
  parseAnyDate,
  addMonthsClamped,
  calculateEndDate,
  computeDueDate,
  getEffectiveMonthIndex,
  computeTdsBreakdown,
  reconcileUploadedRent,
  validateExactFullMonthAmount,
  buildRentalScheduleAndSummary,
  applyPayoutToSchedule,
  updatePassbookMonthStatus
} from '../services/rentalCalculationEngine.js';
import {
  addMonthsClampedISO,
  computeTdsBreakdown as feComputeTds,
  validateFullMonthGrossAmount as feValidateFullMonth
} from '../../frontend/src/utils/rentalCalculations.js';

describe('Centralized Rental Calculation Engine', () => {
  it('reconciles the worked example: ₹30,000 gross / 10% TDS / 36 mos across sequential payments & passbook revert', () => {
    const startDate = '2025-01-25';
    const refDate = new Date('2025-05-01T00:00:00Z');

    // Step 1: Initial enrollment with ₹0 paid
    const initial = buildRentalScheduleAndSummary({
      flatNumber: 'A-101',
      startDate,
      tenureMonths: 36,
      dueDayOfMonth: 25,
      guaranteedMonthlyRent: 30000,
      applyTds: true,
      tdsMode: 'percentage',
      tdsPercentage: 10,
      overrideTotalPaid: 0,
      strict: true,
      referenceDate: refDate
    });

    expect(initial.grossRent).toBe(30000);
    expect(initial.tdsAmount).toBe(3000);
    expect(initial.netRent).toBe(27000);
    expect(initial.totalCommitment).toBe(1080000);
    expect(initial.totalPaid).toBe(0);
    expect(initial.amountOutstanding).toBe(1080000);
    expect(initial.paidMonthsCount).toBe(0);
    expect(initial.ledgerEntries).toHaveLength(36);
    // Jan..Apr 25 are <= May 1 -> 'due' (4 months), May.. -> 'upcoming'
    expect(initial.dueCount).toBe(4);
    expect(initial.upcomingCount).toBe(32);

    // Step 2: Pay 1 full month (₹30,000 gross)
    const afterOne = applyPayoutToSchedule({
      flatNumber: 'A-101',
      startDate,
      tenureMonths: 36,
      dueDayOfMonth: 25,
      guaranteedMonthlyRent: 30000,
      applyTds: true,
      tdsMode: 'percentage',
      tdsPercentage: 10,
      existingEntries: initial.ledgerEntries,
      amount: 30000,
      referenceNumber: 'UTR-001',
      referenceDate: refDate
    });

    expect(afterOne.paidMonthsApplied).toEqual([1]);
    expect(afterOne.settledGrossAmount).toBe(30000);
    expect(afterOne.settledTdsAmount).toBe(3000);
    expect(afterOne.settledNetAmount).toBe(27000);
    expect(afterOne.totalPaid).toBe(30000);
    expect(afterOne.amountOutstanding).toBe(1050000);
    expect(afterOne.paidMonthsCount).toBe(1);

    // Step 3: Pay 2 consecutive full months (₹60,000 gross)
    const afterThree = applyPayoutToSchedule({
      flatNumber: 'A-101',
      startDate,
      tenureMonths: 36,
      dueDayOfMonth: 25,
      guaranteedMonthlyRent: 30000,
      applyTds: true,
      tdsMode: 'percentage',
      tdsPercentage: 10,
      existingEntries: afterOne.ledgerEntries,
      amount: 60000,
      referenceNumber: 'UTR-002',
      referenceDate: refDate
    });

    expect(afterThree.paidMonthsApplied).toEqual([2, 3]);
    expect(afterThree.totalPaid).toBe(90000);
    expect(afterThree.amountOutstanding).toBe(990000);
    expect(afterThree.paidMonthsCount).toBe(3);
    expect(afterThree.ledgerEntries[2].cumulativePaid).toBe(90000);
    expect(afterThree.ledgerEntries[2].remainingTenureBalance).toBe(990000);

    // Step 4: Passbook click marks Month 5 PAID directly -> syncs totals
    const afterPassbookClick = updatePassbookMonthStatus({
      flatNumber: 'A-101',
      startDate,
      tenureMonths: 36,
      dueDayOfMonth: 25,
      guaranteedMonthlyRent: 30000,
      applyTds: true,
      tdsMode: 'percentage',
      tdsPercentage: 10,
      existingEntries: afterThree.ledgerEntries,
      monthIndex: 5,
      status: 'paid',
      referenceNumber: 'UTR-005',
      referenceDate: refDate
    });

    expect(afterPassbookClick.paidMonthsCount).toBe(4);
    expect(afterPassbookClick.totalPaid).toBe(120000);
    expect(afterPassbookClick.amountOutstanding).toBe(960000);

    // Step 5: Revert Month 2 back to unpaid -> drops totals & recalculates running cumulative
    const afterRevert = updatePassbookMonthStatus({
      flatNumber: 'A-101',
      startDate,
      tenureMonths: 36,
      dueDayOfMonth: 25,
      guaranteedMonthlyRent: 30000,
      applyTds: true,
      tdsMode: 'percentage',
      tdsPercentage: 10,
      existingEntries: afterPassbookClick.ledgerEntries,
      monthIndex: 2,
      status: 'due',
      referenceDate: refDate
    });

    expect(afterRevert.paidMonthsCount).toBe(3);
    expect(afterRevert.totalPaid).toBe(90000);
    expect(afterRevert.amountOutstanding).toBe(990000);
    expect(afterRevert.ledgerEntries[1].status).toBe('due'); // Feb 25 <= May 1 -> 'due'
    expect(afterRevert.ledgerEntries[1].paymentDate).toBeNull();
    expect(afterRevert.ledgerEntries[4].cumulativePaid).toBe(90000);
    expect(afterRevert.ledgerEntries[35].remainingTenureBalance).toBe(990000);
  });

  it('strictly blocks partial payments, paise fractions, overpayments, and duplicate payouts', () => {
    const base = buildRentalScheduleAndSummary({
      flatNumber: 'B-202',
      startDate: '2025-01-01',
      tenureMonths: 12,
      guaranteedMonthlyRent: 30000,
      applyTds: true,
      tdsPercentage: 10,
      overrideTotalPaid: 330000, // 11 of 12 months paid
      strict: true
    });

    expect(base.paidMonthsCount).toBe(11);
    expect(base.amountOutstanding).toBe(30000);

    // Partial payment (₹15,000)
    expect(() =>
      applyPayoutToSchedule({
        flatNumber: 'B-202',
        startDate: '2025-01-01',
        tenureMonths: 12,
        guaranteedMonthlyRent: 30000,
        existingEntries: base.ledgerEntries,
        amount: 15000
      })
    ).toThrowError(RentalValidationError);

    // Net-amount payment mistake (₹27,000 when Gross is ₹30,000)
    expect(() =>
      applyPayoutToSchedule({
        flatNumber: 'B-202',
        startDate: '2025-01-01',
        tenureMonths: 12,
        guaranteedMonthlyRent: 30000,
        existingEntries: base.ledgerEntries,
        amount: 27000
      })
    ).toThrowError(/Partial payments are not allowed/);

    // Overpayment (₹60,000 when only ₹30,000 remaining)
    expect(() =>
      applyPayoutToSchedule({
        flatNumber: 'B-202',
        startDate: '2025-01-01',
        tenureMonths: 12,
        guaranteedMonthlyRent: 30000,
        existingEntries: base.ledgerEntries,
        amount: 60000
      })
    ).toThrowError(/Overpayment is not allowed/);

    // Duplicate click on already paid month #1
    expect(() =>
      applyPayoutToSchedule({
        flatNumber: 'B-202',
        startDate: '2025-01-01',
        tenureMonths: 12,
        guaranteedMonthlyRent: 30000,
        existingEntries: base.ledgerEntries,
        monthIndex: 1,
        amount: 30000
      })
    ).toThrowError(/already marked as paid/);

    // Duplicate UTR reference number on remaining month #12
    const existingRef = base.ledgerEntries[0].referenceNumber;
    expect(() =>
      applyPayoutToSchedule({
        flatNumber: 'B-202',
        startDate: '2025-01-01',
        tenureMonths: 12,
        guaranteedMonthlyRent: 30000,
        existingEntries: base.ledgerEntries,
        monthIndex: 12,
        amount: 30000,
        referenceNumber: existingRef
      })
    ).toThrowError(/Duplicate payout blocked/);

    // Bulk strict overrideTotalPaid partial rejection
    expect(() =>
      buildRentalScheduleAndSummary({
        flatNumber: 'B-202',
        startDate: '2025-01-01',
        tenureMonths: 12,
        guaranteedMonthlyRent: 30000,
        overrideTotalPaid: 45000,
        strict: true
      })
    ).toThrowError(/Partial month payments are not allowed/);

    // Bulk fractional paise rejection
    expect(() =>
      validateExactFullMonthAmount({
        amount: 30000.5,
        monthlyGross: 30000,
        maxAllowed: 360000
      })
    ).toThrowError(RentalValidationError);
  });

  it('respects 0% TDS, fixed amount TDS, 100% TDS, and ignores stale cached tdsAmount in percentage mode', () => {
    const zeroTds = computeTdsBreakdown({
      grossRent: 31000,
      applyTds: true,
      tdsMode: 'percentage',
      tdsPercentage: 0,
      tdsAmount: 3100 // stale cached TDS amount must be ignored in percentage mode!
    });
    expect(zeroTds.tdsPercentage).toBe(0);
    expect(zeroTds.tdsAmount).toBe(0);
    expect(zeroTds.netRent).toBe(31000);

    // Fixed amount TDS
    const fixedTds = computeTdsBreakdown({
      grossRent: 30000,
      applyTds: true,
      tdsMode: 'amount',
      tdsAmount: 1500
    });
    expect(fixedTds.tdsAmount).toBe(1500);
    expect(fixedTds.tdsPercentage).toBe(5);
    expect(fixedTds.netRent).toBe(28500);

    // Disabled TDS
    const noTds = computeTdsBreakdown({
      grossRent: 30000,
      applyTds: false,
      tdsPercentage: 10
    });
    expect(noTds.tdsAmount).toBe(0);
    expect(noTds.netRent).toBe(30000);

    // reconcileUploadedRent with 100% TDS & missing gross throws cleanly (never falls back to 0.9)
    expect(() =>
      reconcileUploadedRent({
        grossRent: 0,
        netRent: 27000,
        applyTds: true,
        tdsMode: 'percentage',
        tdsPercentage: 100
      })
    ).toThrowError(RentalValidationError);
  });

  it('handles Jan 29/30/31 start dates and leap years without skipping February', () => {
    const nonLeapEnd = calculateEndDate('2025-01-31', 1);
    expect(nonLeapEnd.toISOString().slice(0, 10)).toBe('2025-02-28');

    const leapEnd = calculateEndDate('2024-01-31', 1);
    expect(leapEnd.toISOString().slice(0, 10)).toBe('2024-02-29');

    // Passbook schedule dueDate generation starting Jan 31 with dueDay 25 must include February!
    const febDue = computeDueDate('2025-01-31', 2, 25);
    expect(febDue.toISOString().slice(0, 10)).toBe('2025-02-25');

    // Feb 28/29 clamping when dueDay is 28
    const feb28Due = computeDueDate('2025-01-31', 2, 28);
    expect(feb28Due.toISOString().slice(0, 10)).toBe('2025-02-28');

    // Month index diff stays exact across UTC
    expect(getEffectiveMonthIndex('2025-01-31', '2026-01')).toBe(13);

    // Frontend month clamping mirrors backend
    expect(addMonthsClampedISO('2025-01-31', 1)).toBe('2025-02-28');
    expect(addMonthsClampedISO('2024-01-31', 1)).toBe('2024-02-29');
  });

  it('preserves historical tiered rates across mid-tenure termRevisions', () => {
    const revisions = [
      {
        revisionDate: new Date('2026-01-01T00:00:00Z'),
        effectiveMonthYear: '2026-01',
        appliedFromMonthIndex: 13,
        previousTerms: {
          guaranteedMonthlyRent: 30000,
          applyTds: true,
          tdsMode: 'percentage',
          tdsPercentage: 10,
          tdsAmount: 3000
        },
        newTerms: {
          guaranteedMonthlyRent: 35000,
          applyTds: true,
          tdsMode: 'percentage',
          tdsPercentage: 10,
          tdsAmount: 3500
        }
      }
    ];

    // Total commitment = 12 * 30,000 + 24 * 35,000 = 360,000 + 840,000 = 1,200,000
    const tiered = buildRentalScheduleAndSummary({
      flatNumber: 'C-303',
      startDate: '2025-01-25',
      tenureMonths: 36,
      dueDayOfMonth: 25,
      guaranteedMonthlyRent: 35000,
      applyTds: true,
      tdsMode: 'percentage',
      tdsPercentage: 10,
      termRevisions: revisions,
      overrideTotalPaid: 430000, // 12 * 30,000 (360k) + 2 * 35,000 (70k) = 14 months paid
      strict: true
    });

    expect(tiered.totalCommitment).toBe(1200000);
    expect(tiered.totalPaid).toBe(430000);
    expect(tiered.amountOutstanding).toBe(770000);
    expect(tiered.paidMonthsCount).toBe(14);
    expect(tiered.ledgerEntries[11].grossAmount).toBe(30000);
    expect(tiered.ledgerEntries[12].grossAmount).toBe(35000);
    expect(tiered.ledgerEntries[13].cumulativePaid).toBe(430000);
    expect(tiered.ledgerEntries[13].remainingTenureBalance).toBe(770000);
  });

  it('keeps frontend calculation utilities aligned 100% with backend engine', () => {
    const beTds = computeTdsBreakdown({ grossRent: 45500, applyTds: true, tdsMode: 'percentage', tdsPercentage: 0, tdsAmount: 4550 });
    const feTdsObj = feComputeTds({ grossRent: 45500, applyTds: true, tdsMode: 'percentage', tdsPercentage: 0, tdsAmount: 4550 });
    expect(feTdsObj).toEqual(beTds);

    expect(feValidateFullMonth({ amount: 45500, monthlyGross: 45500, maxAllowed: 91000 })).toEqual({ valid: true, monthsCount: 1 });
    expect(feValidateFullMonth({ amount: 15000, monthlyGross: 45500, maxAllowed: 91000 }).valid).toBe(false);
    expect(feValidateFullMonth({ amount: 136500, monthlyGross: 45500, maxAllowed: 91000 }).valid).toBe(false);
  });

  it('satisfies algebraic balance conservation invariants across 200 property-based random tenures', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1000, max: 100000 }), // grossRent
        fc.integer({ min: 1, max: 60 }), // tenureMonths
        fc.integer({ min: 0, max: 60 }), // paidMonthsRaw
        fc.integer({ min: 0, max: 30 }), // tdsPct
        (grossRent, tenureMonths, paidMonthsRaw, tdsPct) => {
          const paidMonths = Math.min(paidMonthsRaw, tenureMonths);
          const totalPaid = grossRent * paidMonths;

          const res = buildRentalScheduleAndSummary({
            flatNumber: 'PROP-1',
            startDate: '2025-01-15',
            tenureMonths,
            guaranteedMonthlyRent: grossRent,
            applyTds: tdsPct > 0,
            tdsMode: 'percentage',
            tdsPercentage: tdsPct,
            overrideTotalPaid: totalPaid,
            strict: true
          });

          expect(res.ledgerEntries.length).toBe(tenureMonths);
          expect(res.totalCommitment).toBe(grossRent * tenureMonths);
          expect(res.totalPaid).toBe(totalPaid);
          expect(res.totalPaid + res.amountOutstanding).toBe(res.totalCommitment);
          expect(res.paidMonthsCount).toBe(paidMonths);

          const sumPaidRows = res.ledgerEntries
            .filter((e) => e.status === 'paid')
            .reduce((s, e) => s + e.grossAmount, 0);
          expect(sumPaidRows).toBe(res.totalPaid);

          // Partial payment (unless rent === 1) must always throw
          if (grossRent >= 2 && paidMonths < tenureMonths) {
            expect(() =>
              validateExactFullMonthAmount({
                amount: Math.floor(grossRent / 2),
                monthlyGross: grossRent,
                maxAllowed: res.amountOutstanding
              })
            ).toThrowError(RentalValidationError);
          }
        }
      ),
      { numRuns: 200 }
    );
  });
});
