/**
 * Shared Frontend Rental Calculation Helpers
 * Mirrors backend/services/rentalCalculationEngine.js so UI previews and validations
 * match server persistence byte-for-byte.
 */

export const roundRupee = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num);
};

export const daysInMonthUTC = (year, zeroBasedMonth) => {
  return new Date(Date.UTC(year, zeroBasedMonth + 1, 0)).getUTCDate();
};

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

  const trimmed = String(val).trim();
  if (!trimmed || trimmed === '—' || trimmed === '-' || trimmed.toLowerCase() === 'no data') return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (num >= 20000 && num <= 75000) {
      return new Date((Math.floor(num) - 25569) * 86400 * 1000);
    }
  }

  const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month - 1, Math.min(day, daysInMonthUTC(year, month - 1))));
    }
  }

  const ymdMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month - 1, Math.min(day, daysInMonthUTC(year, month - 1))));
    }
  }

  const d = new Date(trimmed);
  if (!Number.isNaN(d.getTime())) {
    if (d.getFullYear() > 3000) {
      const serial = d.getUTCHours() > 12 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
      if (serial >= 20000 && serial <= 75000) {
        return new Date((serial - 25569) * 86400 * 1000);
      }
    }
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }

  return null;
}

export function addMonthsClampedISO(startDate, monthsToAdd) {
  const parsed = parseAnyDate(startDate);
  if (!parsed) return '';

  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth();
  const day = parsed.getUTCDate();

  const totalMonths = year * 12 + month + Number(monthsToAdd || 0);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const clampedDay = Math.min(day, daysInMonthUTC(targetYear, targetMonth));

  const mm = String(targetMonth + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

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
 * Validate strict full-month payment / opening paid balance.
 * Returns { valid: true, monthsCount } or { valid: false, error }.
 */
export function validateFullMonthGrossAmount({
  amount,
  monthlyGross,
  maxAllowed,
  allowZero = false,
  label = 'Amount'
}) {
  if (amount === '' || amount === null || amount === undefined) {
    return allowZero
      ? { valid: true, monthsCount: 0 }
      : { valid: false, error: `${label} is required.` };
  }

  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) {
    return { valid: false, error: `${label} must be a non-negative number.` };
  }
  if (Math.round(num) !== num) {
    return { valid: false, error: `Partial / fractional paise amounts are not allowed for ${label}.` };
  }
  if (num === 0) {
    return allowZero
      ? { valid: true, monthsCount: 0 }
      : { valid: false, error: `${label} must be greater than ₹0.` };
  }

  const gross = roundRupee(monthlyGross);
  if (gross <= 0) {
    return { valid: false, error: 'Monthly gross rent must be greater than ₹0.' };
  }

  if (num < gross || num % gross !== 0) {
    return {
      valid: false,
      error: `Partial payments are not allowed. ${label} (₹${num.toLocaleString('en-IN')}) must be an exact multiple of monthly gross rent (₹${gross.toLocaleString('en-IN')}).`
    };
  }

  if (maxAllowed !== undefined && num > roundRupee(maxAllowed)) {
    return {
      valid: false,
      error: `Overpayment is not allowed. ${label} (₹${num.toLocaleString('en-IN')}) exceeds ₹${roundRupee(maxAllowed).toLocaleString('en-IN')}.`
    };
  }

  return { valid: true, monthsCount: num / gross };
}
