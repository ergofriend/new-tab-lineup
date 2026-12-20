import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type Report = {
  runs?: {
    tool?: { driver?: { name?: string } };
    results?: unknown[];
    invocations?: {
      executionSuccessful?: boolean;
      toolExecutionNotifications?: { level?: string }[];
    }[];
  }[];
};

export function checkCodeQL(reports: Report[]) {
  if (!reports.length) throw new Error('Missing CodeQL SARIF output');
  for (const report of reports) {
    if (!Array.isArray(report.runs) || !report.runs.length) throw new Error('Missing CodeQL runs');
    for (const run of report.runs) {
      if (
        run.tool?.driver?.name !== 'CodeQL' ||
        !Array.isArray(run.results) ||
        !run.invocations?.length ||
        run.invocations.some(
          (invocation) =>
            invocation.executionSuccessful !== true ||
            invocation.toolExecutionNotifications?.some((note) => note.level === 'error'),
        )
      )
        throw new Error('Incomplete CodeQL analysis');
      if (run.results.length)
        throw new Error(
          `CodeQL reported ${run.results.length} finding(s). Manual review required.`,
        );
    }
  }
}

if (import.meta.main) {
  const dir = process.argv[2];
  const reports = readdirSync(dir)
    .filter((file) => file.endsWith('.sarif'))
    .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')));
  checkCodeQL(reports);
  console.log(`Verified ${reports.length} CodeQL report(s) with no findings.`);
}
