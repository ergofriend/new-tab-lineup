export function prepareDemo({ language, sites, showcase }) {
  const event = { addListener() {} };
  const entries = sites.map(([ja, en, url], i) => ({
    id: i + 1,
    favIconUrl: location.origin + '/_favicon/?' + new URLSearchParams({ pageUrl: url }),
    title: language === 'ja' ? ja : en,
    url,
  }));
  const group = (id, ja, en, indices) => ({
    id,
    name: language === 'ja' ? ja : en,
    created: 100 - Number(id),
    tabs: indices.map((index) => entries[index]),
  });
  const folders = showcase
    ? showcase.folders.map((args) => group(...args))
    : [
        group('1', '京都の週末旅行', 'Weekend in Kyoto', [0, 3, 6]),
        group('2', '読みもの', 'Reading list', [1, 4, 7]),
        group('3', '音楽と映像', 'Music and film', [2, 5, 8]),
      ];
  const pick = (...indices) => indices.map((index) => entries[index]);
  if (showcase) {
    localStorage.setItem('clean-new-tab:card-scroll', 'true');
    localStorage.setItem('clean-new-tab:saved-page-limit', '3');
  }
  const api = {
    runtime: {
      getPlatformInfo: () => ({ os: 'win' }),
      id: 'store-preview',
      getURL: (path) => new URL(path, location.origin).href,
    },
    tabs: {
      query: () => (showcase ? pick(...showcase.open) : pick(0, 1, 2, 9)),
      onCreated: event,
      onRemoved: event,
      onUpdated: event,
    },
    sessions: {
      getRecentlyClosed: () =>
        (showcase ? pick(...showcase.closed) : pick(3, 4, 5, 7)).map((tab) => ({
          tab: { ...tab, sessionId: String(tab.id) },
        })),
      onChanged: event,
    },
    topSites: {
      get: () =>
        showcase
          ? showcase.frequent.map(([index, title]) => ({
              title,
              url: new URL(entries[index].url).origin + '/',
            }))
          : pick(6, 7, 8, 11),
    },
    bookmarks: {
      getTree: () => [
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
      ],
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
}

// Stable public destinations, distributed across travel, reference, news, music and everyday tools.
export const sites = [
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
