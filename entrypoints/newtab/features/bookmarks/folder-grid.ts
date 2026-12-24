// A page fills each column top to bottom. All positions below are zero-based.
export interface FolderGrid {
  rows: number;
  columns: number;
  snap: boolean;
}

export function pageCount(length: number, { rows, columns }: FolderGrid) {
  return Math.ceil(length / (rows * columns));
}

export function gridRows(length: number, grid: FolderGrid) {
  // Even the last page can scroll all the way to the top of the list.
  return pageCount(length, grid) * grid.rows;
}

export function firstInRow(row: number, { rows, columns }: FolderGrid) {
  return Math.floor(row / rows) * rows * columns + (row % rows);
}

export function gridCell(index: number, { rows, columns }: FolderGrid) {
  const pageSize = rows * columns;
  const row = Math.floor(index / pageSize) * rows + (index % rows);
  const column = Math.floor(index / rows) % columns;
  return { row, column, pageStart: index % pageSize === 0 };
}

export function visibleEntries(
  visible: readonly number[],
  pinned: readonly number[],
  length: number,
  grid?: FolderGrid,
) {
  if (!grid) return [...new Set([...visible, ...pinned])].toSorted((a, b) => a - b);
  const { rows, columns, snap } = grid;
  const pageSize = rows * columns;
  const indexes = new Set<number>();
  // Keep snap targets mounted for keyboard navigation, including End.
  for (const index of pinned) {
    indexes.add(index);
    if (snap) indexes.add(index - (index % pageSize));
  }
  for (const row of visible) {
    const start = firstInRow(row, grid);
    if (snap) indexes.add(start - (row % rows));
    for (let i = start; i < Math.min(start + pageSize, length); i += rows) indexes.add(i);
  }
  return [...indexes].toSorted((a, b) => a - b);
}
