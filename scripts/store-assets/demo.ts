import type { Language } from '../../entrypoints/newtab/language.ts';

export type DemoSite = [ja: string, en: string, url: string];
type FolderSpec = [id: string, ja: string, en: string, indices: number[]];
type NamedSite = [index: number, title: string];

export interface Showcase {
  open: number[];
  closed: number[];
  frequent: NamedSite[];
  bar: NamedSite[];
  folders: FolderSpec[];
}

export interface DemoOptions {
  language: Language;
  sites: DemoSite[];
  showcase?: Showcase;
}

interface PageData {
  title: string;
  url: string;
  favIconUrl?: string;
}

interface Tab extends PageData {
  id: number;
}

interface Session {
  tab: Tab & { sessionId: string };
}

export interface DemoBookmark {
  id: string | number;
  title: string;
  url?: string;
  type?: 'separator';
  children?: DemoBookmark[];
}

export interface DemoFolder extends DemoBookmark {
  children: DemoBookmark[];
}

type BookmarkTree = { children: DemoFolder[] }[];
type DemoEvent<Args extends unknown[] = []> = {
  addListener(listener: (...args: Args) => void): void;
};
type MaybePromise<T> = T | Promise<T>;
type Store = Record<string, unknown>;
type StorageChanges = Record<string, { oldValue?: unknown; newValue?: unknown }>;

// Only the extension API surface exercised by the demo pages. Tests can replace
// individual reads with delayed or rejected promises to simulate browser events.
interface DemoBrowser {
  runtime: { id: string; getPlatformInfo(): { os: string }; getURL(path: string): string };
  i18n?: { getUILanguage(): string };
  tabs: {
    query: () => MaybePromise<Tab[]>;
    create?(details: { url: string }): MaybePromise<void>;
    update?(target: number | { url: string }): void;
    remove?(id: number): void;
    onCreated: DemoEvent;
    onRemoved: DemoEvent<[id: number]>;
    onUpdated: DemoEvent<
      [id: number, changes: { title?: string; url?: string; status?: string }, tab?: Tab]
    >;
  };
  sessions: {
    getRecentlyClosed: () => MaybePromise<Session[]>;
    restore?(id: string): void;
    onChanged: DemoEvent;
  };
  topSites: { get: (options?: { limit: number }) => PageData[] };
  bookmarks: {
    getTree: () => MaybePromise<BookmarkTree>;
    onCreated: DemoEvent;
    onRemoved: DemoEvent;
    onMoved: DemoEvent;
    onChanged: DemoEvent;
  };
  history: { search: (query: { text: string }) => MaybePromise<Tab[]> };
  storage: {
    local: {
      get(): Store;
      set?(values: Store): MaybePromise<void>;
      remove?(key: string): MaybePromise<void>;
    };
    onChanged: DemoEvent<[changes: StorageChanges, area: string]>;
  };
}

// Scope page globals to the scripts that run inside Playwright, separate from WXT's browser types.
export interface DemoWindow extends Window {
  browser: DemoBrowser;
}

export type Demo = ReturnType<typeof prepareDemo>;

export function prepareDemo({ language, sites, showcase }: DemoOptions) {
  const event = { addListener() {} };
  const entries = sites.map(([ja, en, url], i) => ({
    id: i + 1,
    favIconUrl: location.origin + '/_favicon/?' + new URLSearchParams({ pageUrl: url }),
    title: language === 'ja' ? ja : en,
    url,
  }));
  const group = (...[id, ja, en, indices]: FolderSpec) => ({
    id,
    name: language === 'ja' ? ja : en,
    tabs: indices.map((index) => entries[index]),
  });
  const folders = showcase
    ? showcase.folders.map((args) => group(...args))
    : [
        group('1', '京都の週末旅行', 'Weekend in Kyoto', [0, 3, 6]),
        group('2', '読みもの', 'Reading list', [1, 4, 7]),
        group('3', '音楽と映像', 'Music and film', [2, 5, 8]),
      ];
  const pick = (...indices: number[]) => indices.map((index) => entries[index]);
  if (showcase) {
    localStorage.setItem('clean-new-tab:card-scroll', 'true');
    localStorage.setItem('clean-new-tab:saved-page-limit', '3');
  }
  const rows = showcase ? pick(...showcase.open) : pick(0, 1, 2, 9);
  const closed = (showcase ? pick(...showcase.closed) : pick(3, 4, 5, 7)).map((tab) => ({
    tab: { ...tab, sessionId: String(tab.id) },
  }));
  const frequent = showcase
    ? showcase.frequent.map(([index, title]) => ({
        id: entries[index].id,
        title,
        url: new URL(entries[index].url).origin + '/',
      }))
    : pick(6, 7, 8, 11);
  const tree: BookmarkTree = [
    {
      children: [
        {
          id: '1',
          title: language === 'ja' ? 'ブックマーク バー' : 'Bookmarks bar',
          children: [
            ...(showcase
              ? showcase.bar.map(([index, title]) => ({ ...entries[index], title }))
              : pick(6, 9, 8, 11)),
            ...folders.map(({ id, name, tabs }) => ({
              id,
              title: name,
              children: tabs.map((tab, index) => ({ ...tab, id: id + '-' + index })),
            })),
          ],
        },
      ],
    },
  ];

  const api: DemoBrowser = {
    runtime: {
      getPlatformInfo: () => ({ os: 'win' }),
      id: 'store-preview',
      getURL: (path) => new URL(path, location.origin).href,
    },
    tabs: {
      query: () => rows,
      onCreated: event,
      onRemoved: event,
      onUpdated: event,
    },
    sessions: {
      getRecentlyClosed: () => closed,
      onChanged: event,
    },
    topSites: {
      get: () => frequent,
    },
    bookmarks: {
      getTree: () => tree,
      onCreated: event,
      onRemoved: event,
      onMoved: event,
      onChanged: event,
    },
    history: {
      search: ({ text }) =>
        entries.filter((entry) =>
          (entry.title + ' ' + entry.url).toLowerCase().includes(text.toLowerCase()),
        ),
    },
    storage: {
      local: {
        get: () => ({}),
      },
      onChanged: event,
    },
  };
  Object.defineProperty(globalThis, 'browser', { value: api, configurable: true });
  localStorage.setItem('clean-new-tab:language', language);
  return { api, entries, tree, rows, closed, frequent };
}

// Stable public destinations, distributed across travel, reference, news, music and everyday tools.
export const sites: DemoSite[] = [
  [
    '京都の地図 · Google マップ',
    'Kyoto map · Google Maps',
    'https://www.google.com/maps/place/Kyoto',
  ],
  ['世界のニュース · BBC', 'World news · BBC', 'https://www.bbc.com/news/world'],
  ['音楽を探す · Spotify', 'Browse music · Spotify', 'https://open.spotify.com/'],
  ['京都駅 · JRおでかけネット', 'Kyoto Station · JR West', 'https://www.jr-odekake.net/eki/'],
  ['科学の話題 · NHK', 'Science news · NHK', 'https://www3.nhk.or.jp/news/'],
  ['作品を探す · IMDb', 'Discover films · IMDb', 'https://www.imdb.com/chart/top/'],
  ['京都市 · Wikipedia', 'Kyoto · Wikipedia', 'https://ja.wikipedia.org/wiki/京都市'],
  [
    '本を探す · 国立国会図書館',
    'Find a book · National Diet Library',
    'https://ndlsearch.ndl.go.jp/',
  ],
  ['動画を見る · YouTube', 'Watch videos · YouTube', 'https://www.youtube.com/'],
  ['天気予報 · 気象庁', 'Weather forecast · JMA', 'https://www.jma.go.jp/bosai/forecast/'],
  ['京都の観光案内', 'Kyoto travel guide', 'https://kyoto.travel/'],
  ['レシピを探す · クックパッド', 'Find recipes · Cookpad', 'https://cookpad.com/'],
];
