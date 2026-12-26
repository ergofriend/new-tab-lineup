import type * as ja from './ja';

function quantity(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export const search: typeof ja.search = {
  omnibox: 'Search tabs, bookmarks, and history',
  kinds: {
    tab: 'Tab',
    closed: 'Closed',
    bookmark: 'Bookmark',
    history: 'History',
    top: 'Top',
  },
  windowTitle: (count, title) => `${quantity(count, 'tab')} (${title})`,
};

export const page: typeof ja.page = {
  search,
  title: 'New Tab',
  close: 'Close',
  cancel: 'Cancel',
  retry: 'Retry',
  results: {
    label: search.omnibox,
    heading: 'Search results',
    hint: '↑↓ Navigate · Enter Open · Esc Clear',
    searching: 'Searching history…',
    empty: 'No matches',
  },
  dashboard: {
    openTabs: 'Open tabs',
    noOpenTabs: 'No open tabs',
    closedTabs: 'Recently closed tabs',
    noClosedTabs: 'No recently closed tabs',
    topSites: 'Frequently visited sites',
    noTopSites: 'No browsing history yet',
    loadError: 'Could not load this list',
    closeTab: 'Close tab',
    closeTabLabel: (title) => `Close ${title}`,
  },
  bookmarks: {
    bar: 'Bookmarks bar',
    heading: 'Bookmark folders',
    actions: 'Folder actions',
    options: 'Folder options',
    manage: 'Manage bookmarks',
    unnamed: 'Unnamed folder',
    folderCount: (count) => quantity(count, 'folder'),
    itemCount: (count) => quantity(count, 'item'),
    pagination: 'Folder pages',
    previousPage: 'Previous page',
    nextPage: 'Next page',
    page: (current, total) => `Page ${current} of ${total}`,
    expand: 'Expand folder',
    overview: 'Back to overview',
    search: 'Search this folder',
    escape: 'Esc',
    top: 'Back to top',
    path: 'Folder path',
    showPath: 'Show folder path',
    empty: 'This folder is empty',
    noFolders: 'No bookmark folders yet',
    createFolder: 'Folders you create in your browser appear here.',
    loadError: 'Could not load bookmarks',
    checkPermission: 'Check bookmark permissions in your browser.',
    refreshError: 'Bookmarks could not be refreshed. Previously loaded links may be out of date.',
    openError: 'Could not open the page',
    fileBlocked: 'Browser restrictions prevented opening the file:// link',
  },
  bulk: {
    open: (count, filtered) => {
      if (!count) return 'No links to open';
      return filtered ? `Open matching links (${count})` : `Open direct links (${count})`;
    },
    openFirst: (count, total, filtered) =>
      `Open first ${count} of ${total} ${filtered ? 'matching' : 'direct'} links`,
    title: 'Open links in new tabs?',
    description: (path, count, filtered) =>
      `Open all ${count} ${filtered ? 'matching ' : ''}links directly in “${path}”, excluding subfolders.`,
    limitedDescription: (path, count, total, filtered) =>
      `Only ${filtered ? 'matching ' : ''}links 1–${count} of ${total} directly in “${path}” will open. The rest will stay closed.`,
    confirm: (count) => `Open ${quantity(count, 'link')}`,
    opening: 'Opening links',
    stop: 'Stop opening links',
    changed: 'Bookmarks changed. Opening canceled.',
    summary: (opened, failed, skipped) =>
      `Opened ${opened} · Failed ${failed} · Skipped ${skipped}`,
    opened: (count) => `Opened ${quantity(count, 'tab')}`,
  },
  legacy: {
    heading: 'Previously saved folders',
    explanation: 'These folders are stored on this device, separately from browser bookmarks.',
    storage: { web: 'Local storage', extension: 'Extension storage' },
    linkCount: (count) => quantity(count, 'link'),
    empty: 'No links',
    incomplete: 'Some data could not be read.',
    loadError: 'Some saved folders could not be loaded. Reload to retry.',
    remove: 'Delete this folder',
    title: 'Delete this saved folder?',
    description: (name, detail) =>
      `Only “${name}” (${detail}) and its contents will be permanently deleted from this device. Browser bookmarks are unaffected. This cannot be undone.`,
    deleteIncomplete: ' Unreadable data will also be deleted.',
    confirm: 'Permanently delete',
    deleted: 'Saved folder deleted',
    deleteError: 'Could not delete the folder. Check its contents and try again.',
  },
  settings: {
    title: 'Settings',
    displayStyle: 'Display style',
    groups: { tabs: 'Tabs and sites', bookmarks: 'Bookmarks', general: 'General' },
    customHint: 'Change the rows or scrolling below to save a custom layout.',
    styles: { compact: 'Compact', relaxed: 'Roomy', custom: 'Custom' },
    language: 'Display language',
    theme: 'Theme',
    system: 'Use system setting',
    light: 'Light',
    dark: 'Dark',
    showOpenTabs: 'Show open tabs',
    dashboardRows: 'Rows to show',
    fiveRows: 'Up to 5 rows',
    autoRows: 'Auto (5–12 rows)',
    allRows: 'All',
    showUrls: 'Show URLs',
    folderRows: 'Rows per folder',
    rows: (count) => quantity(count, 'row'),
    folderScroll: 'Expanded folder scrolling',
    normalScroll: 'Snap off',
    snapScroll: 'Snap on',
    layoutStatus: (style, dashboard, rows, scrolling, urls) =>
      `${style}, tabs and sites ${dashboard}, ${rows} per folder, ${scrolling}, URLs ${urls ? 'visible' : 'hidden'}`,
    topSitesLimit: 'Maximum frequently visited sites shown',
    upTo: (limit) => `Up to ${limit}`,
    saveError: 'Could not save view settings',
  },
  notifications: {
    title: 'Notifications',
    close: 'Dismiss notification',
    dismiss: 'Dismiss',
    fileBlocked: (count) =>
      count === 1
        ? 'Browser restrictions prevent opening file:// links'
        : `Browser restrictions prevent opening ${count} file:// links`,
    copyUrl: 'Copy URL',
    copyUrls: 'Copy URLs',
    copyOne: (url) => `Copy ${url}`,
    copyMany: (count) => `Copy ${count} file:// URLs`,
    copied: 'Copied',
    copyFailed: 'Copy failed',
    manualCopy: 'URLs for manual copying',
    more: (count) => ` (+${count} more)`,
  },
};
