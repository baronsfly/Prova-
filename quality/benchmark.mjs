import {performance} from 'node:perf_hooks';
import {displayRows} from '../Common/modules/activity-reads.mjs';
import {createLogbookSearch} from '../Common/modules/logbook-search.mjs';
import {projectUniversalPayroll,normalizeConfig} from '../Common/modules/universal-payroll.mjs';
import {createRosterPlanning} from '../Common/modules/roster-planning.mjs';
import {sectionDigest} from '../Common/modules/record-digest.mjs';
import {parseIcs} from '../Common/modules/calendar-import.mjs';
const output=[];
for(const count of [1000,10000,30000,50000]){
  const rows=Array.from({length:count},(_,i)=>({recordKind:'activity',id:'synthetic-'+i,date:'2026-12-01',flightNo:'TEST'+i,credit:60,dutyType:'Flight'}));
  const times={};
  function measure(name,operation){const start=performance.now(),result=operation();times[name]=+(performance.now()-start).toFixed(2);return result}
  const view=measure('coreReadMs',()=>displayRows(rows)),airports={};
  const search=createLogbookSearch({upper:v=>String(v).toUpperCase(),getAirportIndex:()=>airports});
  measure('logbookSearchMs',()=>view.filter(row=>search.logbookMatchesQuery(row,'TEST999')));
  const roster=createRosterPlanning({displayActivityRows:()=>view,inMonth:()=>true,creditMinsForEntry:r=>r.credit});
  measure('monthlyCreditAndPayrollMs',()=>projectUniversalPayroll({config:normalizeConfig({}),viewMonth:'2026-12',factsByMonth:{'2026-12':{creditHours:roster.monthCreditMins('2026-12')/60,flightCount:count}}}));
  const ics=rows.map(r=>'BEGIN:VEVENT\nUID:'+r.id+'\nDTSTART:20261201T080000Z\nEND:VEVENT').join('\n');
  measure('calendarParseMs',()=>parseIcs(ics));
  measure('localDigestMs',()=>sectionDigest(rows));
  output.push({activities:count,...times,processRssMiB:+(process.memoryUsage().rss/1048576).toFixed(1)});
}
console.log(JSON.stringify(output,null,2));
