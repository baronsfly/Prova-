/**
 * Read-only view models (§01 Main, §03 Details, §04 Included, §06 PDF).
 * Screens never feed other modules — they only read from DB / engine outputs.
 * Display adapter recovers 16.12 carriers when new LEGO fields are empty/0 (no DB write).
 */

import {formatDurationText, formatPayableText} from './layover-quantities.mjs';
import {toPayrollLayoverInput} from './layover-contracts.mjs';
import {projectPayrollLayoverAmount} from './universal-payroll.mjs';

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

function sumComponentGross(components){
  if(!Array.isArray(components) || !components.length) return 0;
  return components.reduce((sum, row) => sum + positiveNumber(row?.gross), 0);
}

/**
 * Pure display resolve: new non-zero wins; else 16.12 carriers
 * (overrides, universalLayover, M08 live projector, trip−duty, rate×hours). Never writes DB.
 */
export function resolveLayoverDisplay(trip = {}, opts = {}){
  const q = trip?.layoverQuantities || null;
  const snap = trip?.universalLayover || null;
  const overrides = trip?.tripOverrides || null;

  const qPayableMins = positiveNumber(q?.totalPayableMinutes);
  const qQty = positiveNumber(q?.payableQuantity);
  const qNonHours = !!(q && q.payableUnit && q.payableUnit !== 'hours' && qQty > 0);
  const hasNewPayable = !!(q && (qPayableMins > 0 || qNonHours));

  let payableMins = 0;
  let payableText = '';
  if(hasNewPayable){
    payableText = formatPayableText(q);
    payableMins = qPayableMins || (q.payableUnit === 'hours' ? Math.round(qQty * 60) : 0);
  }else{
    const storedLay = positiveNumber(trip?.layover);
    if(storedLay > 0){
      payableMins = storedLay;
    }else{
      const overrideLay = positiveNumber(overrides?.layover);
      const snapLay = positiveNumber(snap?.paidLayoverMinutes);
      const tripMins = Number(trip?.trip);
      const dutyMins = Number(trip?.duty);
      const recovered = Number.isFinite(tripMins) && Number.isFinite(dutyMins)
        ? Math.max(0, tripMins - dutyMins)
        : 0;
      payableMins = overrideLay || snapLay || recovered || 0;
    }
    payableText = formatDurationText(payableMins);
  }

  const durationMins = positiveNumber(q?.totalDurationMinutes)
    || positiveNumber(trip?.trip)
    || positiveNumber(snap?.tripMinutes)
    || 0;

  // §02 Not Received: zeros Calculated Amount; time stays visible; nothing to Payroll.
  const notReceived = !!(trip?.notReceived || q?.notReceived);
  let amountValue = 0;
  let currency = String(trip?.allowanceCurrency || opts.currency || '').toUpperCase();
  if(!notReceived){
    amountValue = positiveNumber(trip?.allowance);
    if(!amountValue){
      amountValue = positiveNumber(overrides?.allowance)
        || positiveNumber(snap?.grossTotal)
        || sumComponentGross(snap?.components);
    }
    if(!amountValue && opts.payrollConfig){
      const live = projectPayrollLayoverAmount({
        config: opts.payrollConfig,
        input: toPayrollLayoverInput(trip, q || trip?.layoverQuantities || null)
      });
      amountValue = positiveNumber(live.amount);
      if(!currency) currency = String(live.currency || opts.currency || '').toUpperCase();
    }
    if(!amountValue){
      const rate = positiveNumber(trip?.hourlyRate) || positiveNumber(opts.rate);
      if(rate > 0 && payableMins > 0){
        amountValue = Math.round((payableMins / 60) * rate * 100) / 100;
      }
    }
  }
  if(!currency){
    currency = String(snap?.currency || opts.currency || '').toUpperCase();
  }

  const cashText = positiveNumber(trip?.cashAmount) > 0
    ? moneyText(trip.cashAmount, trip.cashCurrency)
    : '';

  return {
    payableMins,
    payableText,
    durationMins,
    durationText: formatDurationText(durationMins),
    amountValue,
    amountText: moneyText(amountValue, currency),
    currency,
    cashText,
    notReceived,
    // Historical freeze removed — always editable.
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
  const name = opts.name || trip.stations || 'LAYOVER';
  const display = resolveLayoverDisplay(trip, opts);
  const money = xorDisplayMoney(display);
  return {
    id: trip.id,
    name,
    monthYear: monthYearFromStart(trip.start),
    start: trip.start,
    end: trip.end,
    totalPayableTime: display.payableText,
    amount: money.amount,
    cash: money.cash,
    payableMins: display.payableMins,
    amountValue: display.cashText ? positiveNumber(trip?.cashAmount) : display.amountValue,
    amountFrozen: false,
    readOnly: false
  };
}

/** §03 Details */
export function detailsLayoverView(trip, opts = {}){
  const display = resolveLayoverDisplay(trip, opts);
  const money = xorDisplayMoney(display);
  return {
    id: trip.id,
    name: opts.name || trip.stations || 'LAYOVER',
    start: trip.start,
    end: trip.end,
    totalDuration: display.durationText,
    totalPayableTime: display.payableText,
    amount: money.amount,
    // No separate "Cash Received" row — XOR folds cash into Amount.
    cashReceived: '',
    remarks: trip.remarks || '',
    amountFrozen: false,
    readOnly: false,
    canEdit: true,
    canDelete: true
  };
}

/** §04 Included Entries — omit zero deductions; Duty Time only on last duty leg. */
export function includedEntriesView(entries = [], quantities = null){
  const deducted = new Map((quantities?.included || []).map(row => [row.id, row]));
  const list = entries || [];
  const lastDutyIndex = [...list].map((e, i) => ({e, i})).reverse().find(x => Number(x.e.totalDuty) > 0 || deducted.get(x.e.id)?.dutyMinutes > 0)?.i ?? -1;

  return list.map((entry, index) => {
    const row = deducted.get(entry.id) || {};
    const credit = Number(row.creditMinutes || 0);
    const flight = Number(row.flightMinutes || 0);
    const duty = index === lastDutyIndex ? Number(row.dutyMinutes || entry.totalDuty || 0) : 0;
    const deductions = [];
    if(credit > 0) deductions.push({label: 'Credit Time', text: formatDurationText(credit)});
    if(flight > 0) deductions.push({label: 'Flight Time', text: formatDurationText(flight)});
    if(duty > 0) deductions.push({label: 'Duty Time', text: formatDurationText(duty)});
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
  return (trips || []).map(trip => {
    const display = resolveLayoverDisplay(trip, opts);
    const notReceived = display.notReceived || !!trip.notReceived;
    const paidInCash = !!trip.paidInCash;
    const inPayroll = !(notReceived || paidInCash || trip.payslipInclusion === 'outside' || trip.paidOutsidePayslip || trip.universalLayover?.payslip === 'excluded');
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
      name: trip.stations || 'Layover',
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
    {label: 'Total Duration', value: formatDurationText(quantities.totalDurationMinutes), money: ''},
    {label: 'Total Payable Time', value: formatPayableText(quantities), money: ''}
  ];
  if(quantities.deductedMinutes > 0){
    rows.splice(1, 0, {label: 'Deductions', value: formatDurationText(quantities.deductedMinutes), money: ''});
  }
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
