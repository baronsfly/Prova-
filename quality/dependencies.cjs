module.exports = {
  forbidden: [
    { name: 'no-cycle', severity: 'error', from: {}, to: { circular: true } },
    { name: 'common-independent-of-platform', severity: 'error', from: {path:'^Common/'}, to:{path:'^(Web|IOS|Android|Desktop)/'} },
    { name: 'core-independent-of-payroll-and-sync', severity: 'error', from:{path:'^Common/modules/(core-records|operational-persist|activity-reads)\\.mjs$'},to:{path:'(payroll|payslip|auth-session)'} },
    { name: 'read-model-without-writer', severity:'error',from:{path:'^Common/modules/(activity-reads|easa-export|statistics|logbook-search)\\.mjs$'},to:{path:'operational-persist|src/storage'} },
    { name: 'unresolved-local-import', severity:'error',from:{},to:{couldNotResolve:true,path:'^\\.'} }
  ],
  options: {doNotFollow:{path:'node_modules|Common/vendor'}, exclude:{path:'Common/vendor'}, enhancedResolveOptions:{extensions:['.js','.mjs','.cjs','.json']} }
};
