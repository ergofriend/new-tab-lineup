import { expect, it } from 'vitest';
import { firstInRow, gridCell, gridRows, visibleEntries } from '../features/bookmarks/folder-grid';

const normal = { columns: 3, rows: 10, snap: false };
const snap = { ...normal, snap: true };

it('fills each column down before moving right and restarts at the left on the next page', () => {
  expect(gridCell(2, normal)).toEqual({ row: 2, column: 0, pageStart: false });
  expect(gridCell(10, normal)).toEqual({ row: 0, column: 1, pageStart: false });
  expect(gridCell(29, normal)).toEqual({ row: 9, column: 2, pageStart: false });
  expect(gridCell(30, normal)).toEqual({ row: 10, column: 0, pageStart: true });
  expect(visibleEntries([9, 10], [], 31, normal)).toEqual([9, 19, 29, 30]);
});

it('reserves a full final page in both modes without adding empty entries', () => {
  const lengths = [0, 1, 10, 11, 29, 30, 31, 60, 64];
  for (const grid of [normal, snap]) {
    expect(lengths.map((n) => gridRows(n, grid))).toEqual([0, 10, 10, 10, 10, 10, 20, 20, 30]);
    expect(visibleEntries([20, 21, 22, 23, 24, 29], [], 64, grid)).toEqual([60, 61, 62, 63]);
  }
});

it('keeps the scroll anchor and bookmark order for different page sizes', () => {
  for (const [columns, rows] of [
    [1, 1],
    [1, 6],
    [2, 8],
    [3, 7],
    [3, 10],
  ]) {
    const grid = { columns, rows, snap: false };
    const height = gridRows(103, grid);
    const all = Array.from({ length: height }, (_, row) => row);
    expect(visibleEntries(all, [], 103, grid)).toEqual(Array.from({ length: 103 }, (_, i) => i));
    for (const row of all)
      expect(gridCell(firstInRow(row, grid), grid)).toMatchObject({ row, column: 0 });
  }
});

it('mounts snap targets only for visible or keyboard-pinned pages', () => {
  expect(visibleEntries([101, 102], [0, 9999], 10000, snap)).toEqual([
    0, 300, 301, 302, 311, 312, 321, 322, 9990, 9999,
  ]);
});
