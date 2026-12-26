import type { EntryKind } from '../entries';

// Only this part of the catalog is also used by the omnibox.
export const search = {
  omnibox: 'タブ・ブックマーク・履歴を検索',
  kinds: {
    tab: 'タブ',
    closed: '最近閉じたタブ',
    bookmark: 'ブックマーク',
    history: '履歴',
    top: 'よく見るサイト',
  } satisfies Record<EntryKind, string>,
  windowTitle: (count: number, title: string) => `${count}個のタブ (${title})`,
};

const countItems = (count: number) => `${count} 件`;

export const page = {
  search,
  title: '新しいタブ',
  close: '閉じる',
  cancel: 'キャンセル',
  retry: '再試行',
  results: {
    label: 'タブ、ブックマーク、履歴を検索',
    heading: '検索結果',
    hint: '↑↓ 移動 · Enter 開く · Esc クリア',
    searching: '履歴を検索中…',
    empty: '一致する項目がありません',
  },
  dashboard: {
    openTabs: '開いているタブ',
    noOpenTabs: '開いているタブはありません',
    closedTabs: '最近閉じたタブ',
    noClosedTabs: '最近閉じたタブはありません',
    topSites: 'よく見るサイト',
    noTopSites: '履歴がまだありません',
    loadError: '一覧を読み込めませんでした',
    closeTab: 'タブを閉じる',
    closeTabLabel: (title: string) => `${title} を閉じる`,
  },
  bookmarks: {
    bar: 'ブックマークバー',
    heading: 'ブックマークフォルダー',
    actions: 'フォルダー一覧の操作',
    options: 'フォルダーの操作',
    manage: 'ブックマークを管理',
    unnamed: '名前のないフォルダー',
    folderCount: countItems,
    itemCount: countItems,
    pagination: 'ページ切り替え',
    previousPage: '前のページ',
    nextPage: '次のページ',
    page: (current: number, total: number) => `全${total}ページ中${current}ページ目`,
    expand: '大きく表示',
    overview: '一覧に戻る',
    search: 'このフォルダー内を検索',
    escape: 'Esc',
    top: '先頭に戻る',
    path: 'フォルダーの場所',
    showPath: 'フォルダーの場所を表示',
    empty: 'このフォルダーは空です',
    noFolders: 'ブックマークフォルダーはありません',
    createFolder: 'ブラウザでフォルダーを作成すると、ここに表示されます。',
    loadError: 'ブックマークを読み込めませんでした',
    checkPermission: 'ブラウザのブックマーク権限を確認してください。',
    refreshError: 'ブックマークを更新できませんでした。表示中のリンクは古い可能性があります。',
    openError: 'ページを開けませんでした',
    fileBlocked: 'ブラウザの制限で file:// を直接開けませんでした',
  },
  bulk: {
    open: (count: number, filtered: boolean) => {
      if (!count) return '開けるリンクがありません';
      return filtered ? `検索結果のリンクを開く（${count}件）` : `直下のリンクを開く（${count}件）`;
    },
    openFirst: (count: number, total: number, filtered: boolean) =>
      `${filtered ? '検索結果' : '直下'}の先頭${count}件を開く（全${total}件）`,
    title: 'リンクを新しいタブで開きますか？',
    description: (path: string, count: number, filtered = false) =>
      `「${path}」直下の${filtered ? '検索に一致した' : ''}リンク${count}件を開きます。子フォルダーは含みません。`,
    limitedDescription: (path: string, count: number, total: number, filtered = false) =>
      `「${path}」直下の${filtered ? '検索に一致した' : ''}リンク全${total}件のうち、先頭の1〜${count}件だけを開きます。残りは開きません。`,
    confirm: (count: number) => `${count}件を開く`,
    opening: 'リンクを開いています',
    stop: '残りを中止',
    changed: 'ブックマークが更新されたため、操作を中止しました',
    summary: (opened: number, failed: number, skipped: number) =>
      `開いたリンク ${opened}件、失敗 ${failed}件、未実行 ${skipped}件`,
    opened: (count: number) => `${count}件のタブを開きました`,
  },
  legacy: {
    heading: '以前保存したフォルダー',
    explanation:
      'この端末に保存された旧フォルダーです。ブラウザのブックマークとは別に管理されています。',
    storage: { web: 'ローカル保存', extension: '拡張機能' },
    linkCount: countItems,
    empty: 'リンクはありません',
    incomplete: '読み取れないデータがあります。',
    loadError: '一部の旧フォルダーを読み込めませんでした。再読み込みしてください。',
    remove: 'このフォルダーを削除',
    title: '旧フォルダーを削除しますか？',
    description: (name: string, detail: string) =>
      `「${name}」（${detail}）とその中身だけをこの端末から完全に削除します。ブラウザのブックマークには影響しません。元に戻せません。`,
    deleteIncomplete: ' 読み取れないデータも削除されます。',
    confirm: '完全に削除',
    deleted: '旧フォルダーを削除しました',
    deleteError: '削除できませんでした。内容を確認してから再試行してください。',
  },
  settings: {
    title: '設定',
    displayStyle: '表示スタイル',
    groups: { tabs: 'タブとサイト', bookmarks: 'ブックマーク', general: '共通' },
    customHint: '下の行数やスクロールを変更すると、独自の設定を保存できます',
    styles: { compact: 'コンパクト', relaxed: 'ゆったり', custom: 'カスタム' },
    language: '表示言語',
    theme: 'テーマ',
    system: 'システムに合わせる',
    light: 'ライト',
    dark: 'ダーク',
    showOpenTabs: '開いているタブを表示',
    dashboardRows: '表示行数',
    fiveRows: '最大5行',
    autoRows: '自動（5〜12行）',
    allRows: 'すべて',
    showUrls: 'URLを表示',
    folderRows: 'フォルダーの行数',
    rows: (count: number) => `${count}行`,
    folderScroll: '拡大時のスクロール',
    normalScroll: 'スナップなし',
    snapScroll: 'スナップあり',
    layoutStatus: (
      style: string,
      dashboard: string,
      rows: string,
      scrolling: string,
      urls: boolean,
    ) =>
      `${style}、タブとサイトは${dashboard}、フォルダーは${rows}、${scrolling}、URL${urls ? '表示' : '非表示'}`,
    topSitesLimit: 'よく見るサイトの表示上限',
    upTo: (limit: number) => `最大${limit}件`,
    saveError: '表示設定を保存できませんでした',
  },
  notifications: {
    title: '通知',
    close: '通知を閉じる',
    dismiss: '閉じる',
    fileBlocked: (count: number) =>
      count === 1
        ? 'ブラウザの制限で file:// を直接開けません'
        : `ブラウザの制限で ${count} 件の file:// を直接開けません`,
    copyUrl: 'URL をコピー',
    copyUrls: 'URL をコピー',
    copyOne: (url: string) => `${url} をコピー`,
    copyMany: (count: number) => `${count} 件の file:// URL をコピー`,
    copied: 'コピー済み',
    copyFailed: 'コピー失敗',
    manualCopy: '手動コピー用のURL',
    more: (count: number) => ` (ほか${count}件)`,
  },
};
