/**
 * Centralized Rental Calculation Engine (Single Source of Truth)
 * -----------------------------------------------------------------------------
 * Canonical financial basis:
 *   1. Total Commitment (Gross) = Sum of monthly gross rent (before TDS) across tenureMonths.
 *      If termRevisions apply mid-tenure, each month uses its effective tier's gross rent.
 *   2. Total Paid (Gross) = Sum of grossAmount across all 'paid' passbook months
 *      (= monthlyGrossRent * paidMonthsCount for fixed-rate tenures).
 *   3. Remaining Balance = Math.max(0, totalCommitment - totalPaid).
 *   4. Strict Full-Month Policy = Partial payments and overpayments are rejected on writes.
 *      Bidirectional synchronization keeps Flat.rentalDetails totals and ledgerEntries aligned.
 */

export class RentalValidationError extends Error {
  constructor(message, code = 'RENTAL_VALIDATION_ERROR', statusCode = 400) {
    super(message);
    this.name = 'RentalValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export const roundRupee = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num);
};

export const daysInMonthUTC = (year, zeroBasedMonth) => {
  return new Date(Date.UTC(year, zeroBasedMonth + 1, 0)).getUTCDate();
};

/**
 * Parse dates reliably from ISO strings, Date objects, Excel serial numbers (including
 * corrupted year > 3000 objects from older XLSX parses), or DD/MM/YYYY strings.
 * Normalizes date-only values to UTC midnight to prevent timezone shifts.
 */
export function parseAnyDate(val) {
  if (val === undefined || val === null || val === '') return null;

  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    if (val.getFullYear() > 3000) {
      const serial = val.getUTCHours() > 12 ? val.getUTCFullYear() + 1 : val.getUTCFullYear();
      if (serial >= 20000 && serial <= 75000) {
        return new Date((serial - 25569) * 86400 * 1000);
      }
    }
    return new Date(Date.UTC(val.getUTCFullYear(), val.getUTCMonth(), val.getUTCDate()));
  }

  if (typeof val === 'number' || (!Number.isNaN(Number(val)) && String(val).trim() !== '' && /^\d+(\.\d+)?$/.test(String(val).trim()))) {
    const num = Number(val);
    if (num >= 20000 && num <= 75000) {
      return new Date((Math.floor(num) - 25569) * 86400 * 1000);
    }
  }

  const str = String(val).trim();
  if (!str || str === '—' || str === '-' || str.toLowerCase() === 'no data') return null;

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    const day = Number(d);
    const month = Number(m);
    const year = Number(y);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month - 1, Math.min(day, daysInMonthUTC(year, month - 1))));
    }
  }

  // YYYY-MM-DD (avoid local timezone shift)
  const ymdMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month - 1, Math.min(day, daysInMonthUTC(year, month - 1))));
    }
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    if (parsed.getFullYear() > 3000) {
      const serial = parsed.getUTCHours() > 12 ? parsed.getUTCFullYear() + 1 : parsed.getUTCFullYear();
      if (serial >= 20000 && serial <= 75000) {
        return new Date((serial - 25569) * 86400 * 1000);
      }
    }
    return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
  }

  return null;
}

/**
 * Add months to a date using UTC calendar math while clamping to the last day
 * of the target month so Jan 31 + 1 month -> Feb 28/29 (never Mar 2/3).
 */
export function addMonthsClamped(startDate, monthsToAdd) {
  const parsed = parseAnyDate(startDate);
  if (!parsed) return null;

  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth();
  const day = parsed.getUTCDate();

  const totalMonths = year * 12 + month + Number(monthsToAdd || 0);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const clampedDay = Math.min(day, daysInMonthUTC(targetYear, targetMonth));

  return new Date(Date.UTC(targetYear, targetMonth, clampedDay));
}

export function calculateEndDate(startDate, tenureMonths = 36) {
  return addMonthsClamped(startDate, Number(tenureMonths || 36));
}

/**
 * Compute monthly due date safely in UTC without month-skip bugs on days 29/30/31.
 */
export function computeDueDate(startDate, monthIndex, dueDayOfMonth = 25) {
  const parsed = parseAnyDate(startDate) || parseAnyDate(new Date());
  const startYear = parsed.getUTCFullYear();
  const startMonth = parsed.getUTCMonth();

  const totalMonths = startYear * 12 + startMonth + Math.max(0, Number(monthIndex || 1) - 1);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const maxDay = daysInMonthUTC(targetYear, targetMonth);
  const desiredDay = Math.min(28, Math.max(1, Number(dueDayOfMonth) || 25));

  return new Date(Date.UTC(targetYear, targetMonth, Math.min(desiredDay, maxDay)));
}

/**
 * Compute 1-based monthIndex corresponding to YYYY-MM relative to startDate.
 */
export function getEffectiveMonthIndex(startDate, effectiveMonthYear) {
  const start = parseAnyDate(startDate);
  if (!start) return 1;

  if (effectiveMonthYear && typeof effectiveMonthYear === 'string' && effectiveMonthYear.includes('-')) {
    const [effY, effM] = effectiveMonthYear.split('-').map(Number);
    if (!Number.isNaN(effY) && !Number.isNaN(effM) && effM >= 1 && effM <= 12) {
      const monthDiff = (effY - start.getUTCFullYear()) * 12 + (effM - (start.getUTCMonth() + 1));
      return Math.max(1, monthDiff + 1);
    }
  }
  return 1;
}

export function formatMonthYearUTC(dateVal) {
  const d = parseAnyDate(dateVal);
  if (!d) return '';
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Compute TDS breakdown cleanly, respecting 0% TDS and ignoring stale cached tdsAmount
 * when tdsMode === 'percentage'.
 */
export function computeTdsBreakdown({
  grossRent = 0,
  applyTds = true,
  tdsMode = 'percentage',
  tdsPercentage,
  tdsAmount
}) {
  const gross = Math.max(0, roundRupee(grossRent));
  const shouldApplyTds = applyTds !== false;
  const resolvedMode = tdsMode === 'amount' ? 'amount' : 'percentage';

  if (!shouldApplyTds) {
    return {
      grossRent: gross,
      applyTds: false,
      tdsMode: resolvedMode,
      tdsPercentage: 0,
      tdsAmount: 0,
      netRent: gross
    };
  }

  let pct = 10;
  let amt = 0;

  if (resolvedMode === 'amount' && tdsAmount !== undefined && tdsAmount !== null && tdsAmount !== '') {
    amt = Math.min(gross, Math.max(0, roundRupee(tdsAmount)));
    pct = gross > 0 ? Number(((amt / gross) * 100).toFixed(2)) : 0;
  } else {
    const rawPct =
      tdsPercentage !== undefined && tdsPercentage !== null && tdsPercentage !== '' && !Number.isNaN(Number(tdsPercentage))
        ? Number(tdsPercentage)
        : 10;
    pct = Math.min(100, Math.max(0, rawPct));
    amt = Math.min(gross, Math.max(0, Math.round(gross * (pct / 100))));
  }

  return {
    grossRent: gross,
    applyTds: true,
    tdsMode: resolvedMode,
    tdsPercentage: pct,
    tdsAmount: amt,
    netRent: Math.max(0, gross - amt)
  };
}

/**
 * Reconcile Excel/uploaded rent figures where user might provide Net OR Gross rent.
 */
export function reconcileUploadedRent({
  grossRent = 0,
  netRent = 0,
  applyTds = true,
  tdsMode = 'percentage',
  tdsPercentage,
  tdsAmount
}) {
  const cleanGross = Math.max(0, roundRupee(grossRent));
  const cleanNet = Math.max(0, roundRupee(netRent));

  if (cleanGross > 0) {
    return computeTdsBreakdown({
      grossRent: cleanGross,
      applyTds,
      tdsMode,
      tdsPercentage,
      tdsAmount: tdsMode === 'amount'
        ? tdsAmount
        : (cleanNet > 0 && applyTds && tdsAmount === undefined && tdsPercentage === undefined
          ? Math.max(0, cleanGross - cleanNet)
          : tdsAmount)
    });
  }

  if (cleanNet > 0) {
    if (applyTds === false) {
      return computeTdsBreakdown({ grossRent: cleanNet, applyTds: false, tdsMode, tdsPercentage: 0, tdsAmount: 0 });
    }
    if (tdsMode === 'amount') {
      const fixedTds = Math.max(0, roundRupee(tdsAmount));
      return computeTdsBreakdown({
        grossRent: cleanNet + fixedTds,
        applyTds: true,
        tdsMode: 'amount',
        tdsAmount: fixedTds
      });
    }
    const rawPct =
      tdsPercentage !== undefined && tdsPercentage !== null && tdsPercentage !== '' && !Number.isNaN(Number(tdsPercentage))
        ? Number(tdsPercentage)
        : 10;
    const clampedPct = Math.min(100, Math.max(0, rawPct));
    if (clampedPct >= 100) {
      throw new RentalValidationError(
        'Cannot derive Gross Rent when TDS percentage is 100% and Gross Rent is not supplied.',
        'INVALID_TDS_RATE'
      );
    }
    const derivedGross = Math.round(cleanNet / (1 - clampedPct / 100));
    return computeTdsBreakdown({
      grossRent: derivedGross,
      applyTds: true,
      tdsMode: 'percentage',
      tdsPercentage: clampedPct
    });
  }

  return computeTdsBreakdown({ grossRent: 0, applyTds, tdsMode, tdsPercentage, tdsAmount });
}

/**
 * Strictly validate an amount against monthly gross rent and max allowed ceiling.
 * Rejects partial months (remainder != 0) and overpayments.
 */
export function validateExactFullMonthAmount({
  amount,
  monthlyGross,
  maxAllowed,
  allowZero = false,
  label = 'Amount'
}) {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount < 0) {
    throw new RentalValidationError(`${label} must be a valid non-negative number.`, 'INVALID_AMOUNT');
  }

  const roundedAmount = roundRupee(numericAmount);
  if (numericAmount !== roundedAmount) {
    throw new RentalValidationError(
      `Partial or fractional amounts are not allowed (${label}: ₹${numericAmount}). Only exact whole-month multiples of monthly rent are accepted.`,
      'PARTIAL_AMOUNT_REJECTED'
    );
  }

  if (roundedAmount === 0) {
    if (!allowZero) {
      throw new RentalValidationError(`${label} must be greater than ₹0.`, 'ZERO_AMOUNT_REJECTED');
    }
    return { valid: true, amount: 0, monthsCount: 0 };
  }

  const gross = roundRupee(monthlyGross);
  if (gross <= 0) {
    throw new RentalValidationError(
      'Monthly gross rent must be greater than ₹0 before recording payments.',
      'INVALID_MONTHLY_RENT'
    );
  }

  if (roundedAmount < gross || roundedAmount % gross !== 0) {
    throw new RentalValidationError(
      `Partial payments are not allowed. ${label} (₹${roundedAmount.toLocaleString('en-IN')}) must be an exact multiple of monthly gross rent (₹${gross.toLocaleString('en-IN')}).`,
      'PARTIAL_PAYMENT_NOT_ALLOWED'
    );
  }

  if (maxAllowed !== undefined && roundedAmount > roundRupee(maxAllowed)) {
    throw new RentalValidationError(
      `Overpayment is not allowed. ${label} (₹${roundedAmount.toLocaleString('en-IN')}) exceeds remaining/total balance (₹${roundRupee(maxAllowed).toLocaleString('en-IN')}).`,
      'OVERPAYMENT_NOT_ALLOWED'
    );
  }

  return {
    valid: true,
    amount: roundedAmount,
    monthsCount: roundedAmount / gross
  };
}

/**
 * Build per-month rate schedule (respecting historical termRevisions tiers if present).
 */
export function buildMonthlyRatesSchedule({
  tenureMonths = 36,
  guaranteedMonthlyRent = 0,
  applyTds = true,
  tdsMode = 'percentage',
  tdsPercentage,
  tdsAmount,
  termRevisions = []
}) {
  const tenure = Math.max(0, Number(tenureMonths) || 0);
  if (tenure === 0) return [];

  const currentTds = computeTdsBreakdown({
    grossRent: guaranteedMonthlyRent,
    applyTds,
    tdsMode,
    tdsPercentage,
    tdsAmount
  });

  const validRevisions = Array.isArray(termRevisions)
    ? termRevisions
      .filter((r) => r && Number(r.appliedFromMonthIndex) >= 1 && r.newTerms && Number(r.newTerms.guaranteedMonthlyRent) > 0)
      .slice()
      .sort((a, b) => {
        const diff = Number(a.appliedFromMonthIndex) - Number(b.appliedFromMonthIndex);
        if (diff !== 0) return diff;
        return new Date(a.revisionDate || 0).getTime() - new Date(b.revisionDate || 0).getTime();
      })
    : [];

  const rates = [];

  for (let m = 1; m <= tenure; m++) {
    let selectedTerms = null;

    if (validRevisions.length > 0) {
      const firstRev = validRevisions[0];
      if (m < Number(firstRev.appliedFromMonthIndex) && firstRev.previousTerms && Number(firstRev.previousTerms.guaranteedMonthlyRent) > 0) {
        selectedTerms = firstRev.previousTerms;
      } else {
        for (let rIdx = 0; rIdx < validRevisions.length; rIdx++) {
          if (Number(validRevisions[rIdx].appliedFromMonthIndex) <= m) {
            selectedTerms = validRevisions[rIdx].newTerms;
          }
        }
      }
    }

    if (selectedTerms) {
      rates.push(
        computeTdsBreakdown({
          grossRent: selectedTerms.guaranteedMonthlyRent,
          applyTds: selectedTerms.applyTds !== false,
          tdsMode: selectedTerms.tdsMode || 'percentage',
          tdsPercentage: selectedTerms.tdsPercentage,
          tdsAmount: selectedTerms.tdsAmount
        })
      );
    } else {
      rates.push({ ...currentTds });
    }
  }

  return rates;
}

/**
 * Determine dynamic unpaid status ('due' vs 'upcoming') against referenceDate in UTC date granularity.
 */
function resolveUnpaidStatus(dueDate, referenceDate = new Date()) {
  const ref = parseAnyDate(referenceDate) || new Date();
  const refEndUTC = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate(), 23, 59, 59, 999);
  const due = parseAnyDate(dueDate);
  if (!due) return 'upcoming';
  return due.getTime() <= refEndUTC ? 'due' : 'upcoming';
}

/**
 * Match a bulk opening/totalPaid amount strictly against tiered monthly schedule.
 * In strict mode, throws 400 on partial remainders or overpayments.
 */
function resolvePaidSetFromBulkAmount({ rates, totalPaid, strict = true }) {
  const totalCommitment = rates.reduce((sum, r) => sum + r.grossRent, 0);
  const amount = Number(totalPaid);

  if (!Number.isFinite(amount) || amount < 0) {
    if (strict) throw new RentalValidationError('Total Paid must be a valid non-negative number.', 'INVALID_AMOUNT');
    return new Set();
  }

  const rounded = roundRupee(amount);
  if (strict && rounded !== amount) {
    throw new RentalValidationError(
      'Partial amounts are not allowed for Total Paid.',
      'PARTIAL_AMOUNT_REJECTED'
    );
  }

  if (rounded === 0) return new Set();

  if (strict && rounded > totalCommitment) {
    throw new RentalValidationError(
      `Overpayment is not allowed. Total Paid (₹${rounded.toLocaleString('en-IN')}) exceeds Total Commitment (₹${totalCommitment.toLocaleString('en-IN')}).`,
      'OVERPAYMENT_NOT_ALLOWED'
    );
  }

  let rem = rounded;
  const paidMonths = new Set();

  for (let i = 0; i < rates.length; i++) {
    const monthGross = rates[i].grossRent;
    if (monthGross <= 0) continue;
    if (rem >= monthGross) {
      paidMonths.add(i + 1);
      rem -= monthGross;
    } else {
      break;
    }
  }

  if (strict && rem !== 0) {
    const nextMonthGross = rates[paidMonths.size]?.grossRent || rates[0]?.grossRent || 0;
    throw new RentalValidationError(
      `Partial month payments are not allowed. Unallocated remainder ₹${rem.toLocaleString('en-IN')} does not match full month rent (₹${nextMonthGross.toLocaleString('en-IN')}).`,
      'PARTIAL_PAYMENT_NOT_ALLOWED'
    );
  }

  return paidMonths;
}

/**
 * Single authoritative passbook & summary synthesizer/recalculator.
 * Keeps ledgerEntries[1..tenure] and rental summary fields 100% synchronized.
 */
export function buildRentalScheduleAndSummary({
  flatNumber = '',
  startDate,
  tenureMonths = 36,
  dueDayOfMonth = 25,
  guaranteedMonthlyRent = 0,
  applyTds = true,
  tdsMode = 'percentage',
  tdsPercentage,
  tdsAmount,
  termRevisions = [],
  existingEntries = [],
  overrideTotalPaid,
  fallbackDisbursedTotal,
  strict = false,
  referenceDate = new Date()
}) {
  const cleanFlatNum = String(flatNumber || '').replace(/[^A-Za-z0-9]/g, '') || 'FLAT';
  const start = parseAnyDate(startDate) || parseAnyDate(referenceDate) || new Date();
  const tenure = Math.max(0, Number(tenureMonths) || 0);
  const rates = buildMonthlyRatesSchedule({
    tenureMonths: tenure,
    guaranteedMonthlyRent,
    applyTds,
    tdsMode,
    tdsPercentage,
    tdsAmount,
    termRevisions
  });

  const totalCommitment = rates.reduce((sum, r) => sum + r.grossRent, 0);
  const totalCommitmentNet = rates.reduce((sum, r) => sum + r.netRent, 0);

  // Map existing structured passbook rows by monthIndex (ignoring legacy un-indexed {payoutDate, amountPaid} rows)
  const existingMap = new Map();
  if (Array.isArray(existingEntries)) {
    existingEntries.forEach((entry) => {
      const mIdx = Number(entry?.monthIndex);
      if (Number.isInteger(mIdx) && mIdx >= 1 && mIdx <= tenure) {
        existingMap.set(mIdx, entry);
      }
    });
  }

  // Decide which months are marked 'paid'
  let forcedPaidSet = null;
  if (overrideTotalPaid !== undefined && overrideTotalPaid !== null && overrideTotalPaid !== '') {
    forcedPaidSet = resolvePaidSetFromBulkAmount({
      rates,
      totalPaid: overrideTotalPaid,
      strict
    });
  } else {
    const existingPaidCount = Array.from(existingMap.values()).filter((e) => e.status === 'paid').length;
    if (existingPaidCount === 0 && Number(fallbackDisbursedTotal) > 0) {
      // Seed schedule from existing opening disbursed amount on legacy/first passbook generation
      forcedPaidSet = resolvePaidSetFromBulkAmount({
        rates,
        totalPaid: fallbackDisbursedTotal,
        strict: false
      });
    }
  }

  // Pass 1: build entries and compute exact paid gross total
  let runningPaidGross = 0;
  let paidMonthsCount = 0;

  const entriesDraft = rates.map((rate, idx) => {
    const m = idx + 1;
    const dueDate = computeDueDate(start, m, dueDayOfMonth);
    const prev = existingMap.get(m);

    const isPaid = forcedPaidSet
      ? forcedPaidSet.has(m)
      : (prev ? prev.status === 'paid' : false);

    if (isPaid) {
      runningPaidGross += rate.grossRent;
      paidMonthsCount += 1;
    }

    const unpaidStatus = resolveUnpaidStatus(dueDate, referenceDate);

    return {
      monthIndex: m,
      dueDate,
      paymentDate: isPaid ? (parseAnyDate(prev?.paymentDate) || dueDate) : null,
      paymentMode: prev?.paymentMode || 'NEFT',
      referenceNumber: isPaid
        ? (prev?.referenceNumber || `NEFT/KV/${cleanFlatNum}/M${String(m).padStart(2, '0')}`)
        : (prev?.status === 'paid' ? '' : (prev?.referenceNumber || '')),
      grossAmount: rate.grossRent,
      tdsDeducted: rate.tdsAmount,
      netAmountPaid: rate.netRent,
      cumulativePaid: runningPaidGross,
      remainingTenureBalance: 0, // populated in pass 2 once totalPaid is known
      status: isPaid ? 'paid' : unpaidStatus,
      remarks: isPaid
        ? (prev?.remarks || (forcedPaidSet ? 'Verified Settled Balance' : `Month ${m} Paid`))
        : (prev?.status === 'paid' ? `Rent Scheduled (${dueDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })})` : (prev?.remarks || `Rent Scheduled (${dueDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })})`))
    };
  });

  // Pass 2: compute exact remainingTenureBalance on every row consistently
  const totalPaid = runningPaidGross;
  const remainingPayable = Math.max(0, totalCommitment - totalPaid);

  let rowPaidSoFar = 0;
  const ledgerEntries = entriesDraft.map((entry) => {
    if (entry.status === 'paid') {
      rowPaidSoFar += entry.grossAmount;
    }
    return {
      ...entry,
      cumulativePaid: rowPaidSoFar,
      remainingTenureBalance: Math.max(0, totalCommitment - rowPaidSoFar)
    };
  });

  const dueCount = ledgerEntries.filter((e) => e.status === 'due').length;
  const upcomingCount = ledgerEntries.filter((e) => e.status === 'upcoming').length;
  const remainingMonths = Math.max(0, tenure - paidMonthsCount);
  const currentTdsSummary = computeTdsBreakdown({
    grossRent: guaranteedMonthlyRent,
    applyTds,
    tdsMode,
    tdsPercentage,
    tdsAmount
  });

  return {
    ...currentTdsSummary,
    startDate: start,
    endDate: calculateEndDate(start, tenure),
    tenureMonths: tenure,
    totalCommitment,
    totalCommitmentNet,
    totalPaid,
    amountOutstanding: remainingPayable,
    paidMonthsCount,
    remainingMonths,
    dueCount,
    upcomingCount,
    completionPercentage: tenure > 0 ? Math.min(100, Math.round((paidMonthsCount / tenure) * 100)) : 0,
    ledgerEntries
  };
}

/**
 * Apply a strict full-month payout against either a specific monthIndex or the next
 * consecutive unpaid month(s) in the passbook schedule.
 */
export function applyPayoutToSchedule({
  flatNumber = '',
  startDate,
  tenureMonths = 36,
  dueDayOfMonth = 25,
  guaranteedMonthlyRent = 0,
  applyTds = true,
  tdsMode = 'percentage',
  tdsPercentage,
  tdsAmount,
  termRevisions = [],
  existingEntries = [],
  fallbackDisbursedTotal = 0,
  monthIndex,
  amount,
  paymentDate,
  paymentMode = 'NEFT',
  referenceNumber = '',
  remarks = '',
  referenceDate = new Date()
}) {
  const current = buildRentalScheduleAndSummary({
    flatNumber,
    startDate,
    tenureMonths,
    dueDayOfMonth,
    guaranteedMonthlyRent,
    applyTds,
    tdsMode,
    tdsPercentage,
    tdsAmount,
    termRevisions,
    existingEntries,
    fallbackDisbursedTotal,
    strict: false,
    referenceDate
  });

  const cleanRef = String(referenceNumber || '').trim();
  if (cleanRef) {
    const duplicateRef = current.ledgerEntries.find(
      (e) => e.status === 'paid' && e.referenceNumber && String(e.referenceNumber).trim() === cleanRef
    );
    if (duplicateRef) {
      throw new RentalValidationError(
        `Duplicate payout blocked: Reference number "${cleanRef}" was already recorded for Month ${duplicateRef.monthIndex}.`,
        'DUPLICATE_PAYMENT_REFERENCE',
        409
      );
    }
  }

  const parsedPayDate = paymentDate ? (parseAnyDate(paymentDate) || new Date()) : new Date();
  const clonedEntries = current.ledgerEntries.map((e) => ({ ...e }));

  if (monthIndex !== undefined && monthIndex !== null && monthIndex !== '') {
    const targetIdx = Number(monthIndex);
    const entry = clonedEntries.find((e) => e.monthIndex === targetIdx);
    if (!entry) {
      throw new RentalValidationError(`Passbook entry for Month ${targetIdx} not found.`, 'MONTH_NOT_FOUND', 404);
    }
    if (entry.status === 'paid') {
      throw new RentalValidationError(
        `Month #${targetIdx} is already marked as paid. Duplicate payment is not allowed.`,
        'MONTH_ALREADY_PAID',
        400
      );
    }
    if (amount !== undefined && amount !== null && amount !== '') {
      validateExactFullMonthAmount({
        amount,
        monthlyGross: entry.grossAmount,
        maxAllowed: entry.grossAmount,
        allowZero: false,
        label: `Month #${targetIdx} Payout`
      });
    }

    entry.status = 'paid';
    entry.paymentDate = parsedPayDate;
    entry.paymentMode = paymentMode || 'NEFT';
    entry.referenceNumber = cleanRef || `NEFT/KV-RENT/M${targetIdx}/${String(flatNumber || 'FLAT').replace(/[^A-Za-z0-9]/g, '')}`;
    entry.remarks = remarks || `Month ${targetIdx} payout recorded`;

    const updated = buildRentalScheduleAndSummary({
      flatNumber,
      startDate,
      tenureMonths,
      dueDayOfMonth,
      guaranteedMonthlyRent,
      applyTds,
      tdsMode,
      tdsPercentage,
      tdsAmount,
      termRevisions,
      existingEntries: clonedEntries,
      strict: true,
      referenceDate
    });

    return {
      ...updated,
      paidMonthsApplied: [targetIdx],
      settledGrossAmount: entry.grossAmount,
      settledTdsAmount: entry.tdsDeducted,
      settledNetAmount: entry.netAmountPaid
    };
  }

  // Auto-allocate FIFO against next consecutive unpaid months
  if (current.amountOutstanding <= 0) {
    throw new RentalValidationError(
      'Full tenure rental commitment is already paid. Overpayment is not allowed.',
      'OVERPAYMENT_NOT_ALLOWED',
      400
    );
  }

  const unpaid = clonedEntries.filter((e) => e.status !== 'paid');
  if (unpaid.length === 0) {
    throw new RentalValidationError(
      'All scheduled tenure months are already paid.',
      'OVERPAYMENT_NOT_ALLOWED',
      400
    );
  }

  const numericPay = Number(amount);
  if (!Number.isFinite(numericPay) || numericPay <= 0) {
    throw new RentalValidationError('Payout amount must be greater than ₹0.', 'INVALID_AMOUNT', 400);
  }
  const roundedPay = roundRupee(numericPay);
  if (roundedPay !== numericPay) {
    throw new RentalValidationError('Partial or fractional payout amounts are not allowed.', 'PARTIAL_AMOUNT_REJECTED', 400);
  }

  if (roundedPay > current.amountOutstanding) {
    throw new RentalValidationError(
      `Overpayment is not allowed. Amount (₹${roundedPay.toLocaleString('en-IN')}) exceeds remaining balance (₹${current.amountOutstanding.toLocaleString('en-IN')}).`,
      'OVERPAYMENT_NOT_ALLOWED',
      400
    );
  }

  let acc = 0;
  const targets = [];
  for (const row of unpaid) {
    if (acc >= roundedPay) break;
    acc += row.grossAmount;
    targets.push(row);
  }

  if (acc !== roundedPay || targets.length === 0) {
    const firstExpected = unpaid[0].grossAmount;
    throw new RentalValidationError(
      `Partial payments are not allowed. Payout (₹${roundedPay.toLocaleString('en-IN')}) must cover an exact number of full upcoming months (next month gross rent: ₹${firstExpected.toLocaleString('en-IN')}).`,
      'PARTIAL_PAYMENT_NOT_ALLOWED',
      400
    );
  }

  let settledTds = 0;
  let settledNet = 0;
  const paidMonthsApplied = [];

  targets.forEach((row) => {
    row.status = 'paid';
    row.paymentDate = parsedPayDate;
    row.paymentMode = paymentMode || 'NEFT';
    row.referenceNumber = targets.length > 1 && cleanRef
      ? `${cleanRef}-M${row.monthIndex}`
      : (cleanRef || `NEFT/KV-RENT/M${row.monthIndex}/${String(flatNumber || 'FLAT').replace(/[^A-Za-z0-9]/g, '')}`);
    row.remarks = remarks || `Month ${row.monthIndex} payout recorded`;
    settledTds += row.tdsDeducted;
    settledNet += row.netAmountPaid;
    paidMonthsApplied.push(row.monthIndex);
  });

  const updated = buildRentalScheduleAndSummary({
    flatNumber,
    startDate,
    tenureMonths,
    dueDayOfMonth,
    guaranteedMonthlyRent,
    applyTds,
    tdsMode,
    tdsPercentage,
    tdsAmount,
    termRevisions,
    existingEntries: clonedEntries,
    strict: true,
    referenceDate
  });

  return {
    ...updated,
    paidMonthsApplied,
    settledGrossAmount: roundedPay,
    settledTdsAmount: settledTds,
    settledNetAmount: settledNet
  };
}

/**
 * Mark a specific passbook month as 'paid' OR revert it back to unpaid ('due'/'upcoming'),
 * then recompute totals cleanly across both passbook entries and summary.
 */
export function updatePassbookMonthStatus({
  flatNumber = '',
  startDate,
  tenureMonths = 36,
  dueDayOfMonth = 25,
  guaranteedMonthlyRent = 0,
  applyTds = true,
  tdsMode = 'percentage',
  tdsPercentage,
  tdsAmount,
  termRevisions = [],
  existingEntries = [],
  fallbackDisbursedTotal = 0,
  monthIndex,
  status = 'paid',
  paymentDate,
  paymentMode,
  referenceNumber,
  remarks,
  referenceDate = new Date()
}) {
  const targetIdx = Number(monthIndex);
  if (!Number.isInteger(targetIdx) || targetIdx < 1) {
    throw new RentalValidationError('Valid positive monthIndex is required.', 'INVALID_MONTH_INDEX', 400);
  }

  const normalized = buildRentalScheduleAndSummary({
    flatNumber,
    startDate,
    tenureMonths,
    dueDayOfMonth,
    guaranteedMonthlyRent,
    applyTds,
    tdsMode,
    tdsPercentage,
    tdsAmount,
    termRevisions,
    existingEntries,
    fallbackDisbursedTotal,
    strict: false,
    referenceDate
  });

  const clonedEntries = normalized.ledgerEntries.map((e) => ({ ...e }));
  const entry = clonedEntries.find((e) => e.monthIndex === targetIdx);
  if (!entry) {
    throw new RentalValidationError(`Passbook entry for Month ${targetIdx} not found.`, 'MONTH_NOT_FOUND', 404);
  }

  const normalizedStatus = String(status || 'paid').toLowerCase();
  if (!['paid', 'due', 'upcoming', 'unpaid'].includes(normalizedStatus)) {
    throw new RentalValidationError(
      `Unsupported status "${status}". Allowed statuses: paid, due, upcoming.`,
      'INVALID_STATUS',
      400
    );
  }

  if (normalizedStatus === 'paid') {
    if (entry.status === 'paid' && !paymentDate && !paymentMode && !referenceNumber && !remarks) {
      throw new RentalValidationError(`Month #${targetIdx} is already marked as paid.`, 'MONTH_ALREADY_PAID', 400);
    }
    entry.status = 'paid';
    entry.paymentDate = paymentDate ? (parseAnyDate(paymentDate) || new Date()) : (entry.paymentDate || new Date());
    if (paymentMode) entry.paymentMode = paymentMode;
    if (referenceNumber) entry.referenceNumber = referenceNumber;
    else if (!entry.referenceNumber) {
      entry.referenceNumber = `NEFT/KV-RENT/M${targetIdx}/${String(flatNumber || 'FLAT').replace(/[^A-Za-z0-9]/g, '')}`;
    }
    if (remarks) entry.remarks = remarks;
  } else {
    // Reverting back to unpaid ('due' or 'upcoming' resolved dynamically by date)
    entry.status = resolveUnpaidStatus(entry.dueDate, referenceDate);
    entry.paymentDate = null;
    entry.referenceNumber = '';
    entry.remarks = remarks || `Rent Scheduled (${new Date(entry.dueDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })})`;
  }

  const updated = buildRentalScheduleAndSummary({
    flatNumber,
    startDate,
    tenureMonths,
    dueDayOfMonth,
    guaranteedMonthlyRent,
    applyTds,
    tdsMode,
    tdsPercentage,
    tdsAmount,
    termRevisions,
    existingEntries: clonedEntries,
    strict: true,
    referenceDate
  });

  return {
    ...updated,
    updatedEntry: updated.ledgerEntries.find((e) => e.monthIndex === targetIdx)
  };
}
