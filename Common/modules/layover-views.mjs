/**
 * Read-only view models (§01 Main, §03 Details, §04 Included, §06 PDF).
 * Screens read the stored layover fields.
 */

import {formatDurationText, formatPayableText} from './layover-quantities.mjs';
import {normalizeStoredTrip} from './universal-payroll.mjs';

function monthYearFromStart(start){
  const d = new Date(String(start || '').includes('T') && !/[Z+-]\d{2}:?\d{2}$/.test(start) ? `${start}Z` : start);
  if(!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'});
}

function moneyText(amount, currency){
  if(amount == null || amount === '' || !Number.isFinite(Number(amount))) return '';
  const n = Number(amount);
  if(!n) return '';
  return `${n.toFixed(2)} ${String(currency || '').toUpperCase()}`.trim();
}

function positiveNumber(value){
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Display reads the stored minutes and the stored amount. */
export function resolveLayoverDisplay(trip = {}, opts = {}){
  const row = normalizeStoredTrip(trip) || {};
  const payableMins = positiveNumber(row.layover);
  const durationMins = positiveNumber(row.trip);
  const notReceived = !!row.notReceived;
  const currency = String(row.allowanceCurrency || opts.currency || '').toUpperCase();
  const amountValue = notReceived ? 0 : positiveNumber(row.allowance);
  const cashText = positiveNumber(row.cashAmount) > 0
    ? moneyText(row.cashAmount, row.cashCurrency)
    : '';
  return {
    payableMins,
    payableText: formatDurationText(payableMins),
    durationMins,
    durationText: formatDurationText(durationMins),
    amountValue,
    amountText: moneyText(amountValue, currency),
    currency,
    cashText,
    notReceived,
    amountFrozen: false
  };
}

/** Cash XOR payslip: one money language — cash currency if cash>0, else payslip amount. */
function xorDisplayMoney(display){
  if(display.cashText) return {amount: display.cashText, cash: ''};
  return {amount: display.amountText || '', cash: ''};
}

/** §01 Main card row */
export function mainLayoverCard(trip, opts = {}){
  const row = normalizeStoredTrip(trip) || {};
  const name = opts.name || row.name || 'LAYOVER';
  const display = resolveLayoverDisplay(row, opts);
  const money = xorDisplayMoney(display);
  return {
    id: row.id,
    name,
    monthYear: monthYearFromStart(row.start),
    start: row.start,
    end: row.end,
    totalPayableTime: display.payableText,
    amount: money.amount,
    cash: money.cash,
    payableMins: display.payableMins,
    amountValue: display.cashText ? positiveNumber(row.cashAmount) : display.amountValue,
    amountFrozen: false,
    readOnly: false
  };
}

/** §03 Details */
export function detailsLayoverView(trip, opts = {}){
  const row = normalizeStoredTrip(trip) || {};
  const display = resolveLayoverDisplay(row, opts);
  const money = xorDisplayMoney(display);
  return {
    id: row.id,
    name: opts.name || row.name || 'LAYOVER',
    start: row.start,
    end: row.end,
    totalDuration: display.durationText,
    totalPayableTime: display.payableText,
    amount: money.amount,
    // No separate "Cash Received" row — XOR folds cash into Amount.
    cashReceived: '',
    remarks: row.remarks || '',
    amountFrozen: false,
    readOnly: false,
    canEdit: true,
    canDelete: true
  };
}

/** §04 Included Entries — only the deduction types selected in settings. */
export function includedEntriesView(entries = [], quantities = null, deduct = null){
  const flags = {
    credit: !!deduct?.credit,
    flight: !!deduct?.flight,
    duty: !!deduct?.duty
  };
  const byId = new Map((quantities?.included || []).map(row => [row.id, row]));
  return (entries || []).map(entry => {
    const row = byId.get(entry.id) || {};
    const deductions = [];
    if(flags.credit && Number(row.creditMinutes) > 0) deductions.push({label: 'Credit Time', text: formatDurationText(row.creditMinutes)});
    if(flags.flight && Number(row.flightMinutes) > 0) deductions.push({label: 'Flight Time', text: formatDurationText(row.flightMinutes)});
    if(flags.duty && Number(row.dutyMinutes) > 0) deductions.push({label: 'Duty Time', text: formatDurationText(row.dutyMinutes)});
    return {
      id: entry.id,
      date: entry.date || '',
      dutyType: entry.dutyType || '',
      from: entry.dep || '',
      to: entry.arr || '',
      deductions,
      // Amount / Cash Received omit if 0 — left empty for screen layer
      amount: '',
      cashReceived: ''
    };
  });
}

/** §06 PDF Layover columns + Out of Payroll */
export function pdfLayoverRows(trips = [], opts = {}){
  return (trips || []).map(source => {
    const trip = normalizeStoredTrip(source) || {};
    const display = resolveLayoverDisplay(trip, opts);
    const notReceived = display.notReceived || !!trip.notReceived;
    const paidInCash = !!trip.paidInCash;
    const inPayroll = !(notReceived || paidInCash || trip.payslipInclusion === 'outside' || trip.paidOutsidePayslip);
    const amount = inPayroll ? display.amountText : '';
    let outOfPayroll = '';
    if(notReceived){
      // Calculated Amount stays zero; cash (if any) may still appear Out of Payroll.
      if(display.cashText) outOfPayroll = display.cashText;
    }else if(!inPayroll){
      const parts = [];
      if(display.amountText) parts.push(display.amountText);
      if(display.cashText) parts.push(display.cashText);
      outOfPayroll = parts.join(' · ');
    }else if(paidInCash && display.cashText){
      outOfPayroll = display.cashText;
    }
    return {
      name: trip.name || 'Layover',
      startDate: String(trip.start || '').slice(0, 10),
      totalTime: display.payableText,
      amount,
      outOfPayroll
    };
  });
}

/** Live Add Layover projection panel (quantities + payroll stub amount). */
export function addLayoverProjectionView(quantities, payrollAmount, opts = {}){
  if(!quantities){
    return {empty: true, htmlHint: 'Enter Layover start and Layover end.'};
  }
  const rows = [
    {label: 'Total Duration', value: formatDurationText(quantities.totalDurationMinutes), money: ''}
  ];
  const deduct = quantities.deduct || {};
  if(deduct.duty) rows.push({label: 'Total Duty Sum', value: formatDurationText(quantities.dutySumMinutes), money: ''});
  if(deduct.credit) rows.push({label: 'Total Credit Sum', value: formatDurationText(quantities.creditSumMinutes), money: ''});
  if(deduct.flight) rows.push({label: 'Total Flight Sum', value: formatDurationText(quantities.flightSumMinutes), money: ''});
  rows.push({label: 'Total Payable Time', value: formatPayableText(quantities), money: ''});
  const amount = payrollAmount?.amount != null && Number(payrollAmount.amount) > 0
    ? moneyText(payrollAmount.amount, payrollAmount.currency || opts.currency)
    : '';
  if(amount && !quantities.notReceived){
    rows.push({label: 'Calculated Amount', value: '', money: amount});
  }
  if(quantities.notReceived){
    rows.push({label: 'Not Received', value: 'On', money: ''});
  }
  if(quantities.paidInCash){
    rows.push({label: 'Paid in Cash', value: 'On', money: payrollAmount?.outOfPayrollAmount ? moneyText(payrollAmount.outOfPayrollAmount, payrollAmount.outOfPayrollCurrency || opts.currency) : ''});
  }
  return {
    empty: false,
    rows,
    warnings: quantities.warnings || []
  };
}
