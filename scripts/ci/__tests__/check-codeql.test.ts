import { expect, it } from 'vitest';
import { checkCodeQL } from '../check-codeql.ts';

const clean = {
  tool: { driver: { name: 'CodeQL' } },
  results: [],
  invocations: [{ executionSuccessful: true }],
};

it('accepts clean CodeQL output', () => {
  expect(() => checkCodeQL([{ runs: [clean] }])).not.toThrow();
});

it.each([
  { reports: [] },
  { reports: [{ runs: [] }] },
  { reports: [{ runs: [{}] }] },
  { reports: [{ runs: [clean, { ...clean, results: [{}] }] }] },
  { reports: [{ runs: [{ ...clean, invocations: [] }] }] },
  { reports: [{ runs: [{ ...clean, invocations: [{ executionSuccessful: false }] }] }] },
  {
    reports: [
      {
        runs: [
          {
            ...clean,
            invocations: [
              { executionSuccessful: true, toolExecutionNotifications: [{ level: 'error' }] },
            ],
          },
        ],
      },
    ],
  },
])('rejects missing, failed or non-clean SARIF %#', ({ reports }) => {
  expect(() => checkCodeQL(reports)).toThrow(/CodeQL/);
});
