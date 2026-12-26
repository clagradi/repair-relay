import {runMatrix} from '../drill/workshop.mjs';

const args=process.argv.slice(2);
if (args.length>1 || (args.length && args[0]!=='--json')) throw new Error('Use node scripts/drill.mjs [--json]');
const report=await runMatrix();
if (args[0]==='--json') console.log(JSON.stringify(report,null,2));
else {
  console.table(report.summary);
  for (const row of report.rows) if (row.failures.length) console.error(row.scenario,row.failures);
}
if (report.summary.passed!==report.summary.total) process.exitCode=1;
