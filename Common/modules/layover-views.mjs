/**
 * Read-only view models (§01 Main, §03 Details, §04 Included, §06 PDF).
 * Screens never feed other modules — they only read from DB / engine outputs.
 */

import {formatDurationText, formatPayableText} from './layover-quantities.mjs';
import {isHistoricalLayover} from './layover-contracts.mjs';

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

/** §01 Main card row */
export function mainLayoverCard(trip, opts = {}){
  const name = opts.name || trip.stations || 'LAYOVER';
  const payableMins = Number(trip.layover ?? trip.layoverQuantities?.totalPayableMinutes ?? trip.trip ?? 0) || 0;
  const payableText = trip.layoverQuantities
    ? formatPayableText(trip.layoverQuantities)
    : formatDurationText(payableMins);
  const amount = moneyText(trip.allowance, trip.allowanceCurrency || opts.currency);
  const cash = Number(trip.cashAmount) > 0
    ? moneyText(trip.cashAmount, trip.cashCurrency)
    : '';
  return {
    id: trip.id,
    name,
    monthYear: monthYearFromStart(trip.start),
    start: trip.start,
    end: trip.end,
    totalPayableTime: payableText,
    amount,
    cash,
    readOnly: isHistoricalLayover(trip)
  };
}

/** §03 Details */
export function detailsLayoverView(trip, opts = {}){
  const q = trip.layoverQuantities;
  const duration = formatDurationText(q?.totalDurationMinutes ?? trip.trip ?? 0);
  const payable = q ? formatPayableText(q) : formatDurationText(trip.layover ?? 0);
  const amount = moneyText(trip.allowance, trip.allowanceCurrency || opts.currency);
  const cash = Number(trip.cashAmount) > 0 ? moneyText(trip.cashAmount, trip.cashCurrency) : '';
  return {
    id: trip.id,
    name: opts.name || trip.stations || 'LAYOVER',
    start: trip.start,
    end: trip.end,
    totalDuration: duration,
    totalPayableTime: payable,
    amount,
    cashReceived: cash,
    remarks: trip.remarks || '',
    readOnly: isHistoricalLayover(trip),
    canEdit: !isHistoricalLayover(trip),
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
    const q = trip.layoverQuantities;
    const payable = q ? formatPayableText(q) : formatDurationText(trip.layover ?? 0);
    const inPayroll = !(trip.notReceived || trip.paidInCash || trip.payslipInclusion === 'outside' || trip.paidOutsidePayslip || trip.universalLayover?.payslip === 'excluded');
    const amount = inPayroll ? moneyText(trip.allowance, trip.allowanceCurrency || opts.currency) : '';
    let outOfPayroll = '';
    if(!inPayroll){
      const parts = [];
      const calc = moneyText(trip.allowance, trip.allowanceCurrency || opts.currency);
      if(calc) parts.push(calc);
      if(Number(trip.cashAmount) > 0) parts.push(moneyText(trip.cashAmount, trip.cashCurrency));
      outOfPayroll = parts.join(' · ');
    }else if(trip.paidInCash && Number(trip.cashAmount) > 0){
      outOfPayroll = moneyText(trip.cashAmount, trip.cashCurrency);
    }
    return {
      name: trip.stations || 'Layover',
      startDate: String(trip.start || '').slice(0, 10),
      totalTime: payable,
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
