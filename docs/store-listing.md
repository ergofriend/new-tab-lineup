# Store listing copy

Use **New Tab Lineup** as the listing name in both languages. The descriptions below apply to Chrome and Firefox.

## English

### Short description

Find open tabs, recently closed pages, bookmarks, and history from a new tab. Save related pages in folders to reopen together.

### Full description

Remember a page about Kyoto, but can't remember whether you bookmarked it or left it open? Open a new tab and type part of its title or address. Each result tells you where it came from. Use the arrow keys to choose a page and press Enter to switch to it, reopen it, or visit it again.

The dashboard also shows your open tabs, recently closed tabs, frequently visited sites, and bookmarks bar. Choose how many recently closed tabs to show. On Firefox, you can also adjust the number of frequently visited sites.

For a trip, project, or reading list, select open tabs and save them in a folder. Add a URL later, edit a page title or address, or remove a page from the folder. Open a single page or reopen the whole folder together. These folders are stored separately from your browser bookmarks.

The interface is available in English and Japanese. Saved folders and preferences stay in your browser profile. No account is required.

## 日本語

### 短い説明

開いているタブ、最近閉じたページ、ブックマーク、閲覧履歴を新しいタブからまとめて検索。関連するページをフォルダーに保存して、一度に開き直せます。

### 詳しい説明

「京都について調べたページ、ブックマークしたかな、それともまだ開いていたかな？」そんなときは、新しいタブでタイトルや URL の一部を入力してください。検索結果には、タブ、最近閉じたページ、ブックマーク、履歴のどこで見つかったかが表示されます。矢印キーで選んで Enter を押すと、そのページに戻れます。

新しいタブを開くだけでも、開いているタブ、最近閉じたタブ、よく見るサイト、ブックマークバーを一覧できます。最近閉じたタブの表示件数を選べるほか、Firefox ではよく見るサイトの表示件数も調整できます。

旅行の下調べや作業の続きは、開いているタブを選んでフォルダーに保存。あとから URL を追加したり、ページ名や URL を編集したり、不要になったページを取り除いたりできます。再開するときは、必要なページだけでも、フォルダーごとでも開けます。

表示言語は日本語と英語から選べます。フォルダーと設定はお使いのブラウザに保存され、アカウント登録は不要です。

## Chrome reviewer fields

**Single purpose (English)** — Help users find and reopen pages from the new tab page using their browser's existing records and folders they save locally.

**単一目的（日本語）** — ブラウザにあるタブ・履歴などの情報と、利用者がローカルに保存したフォルダーを使い、新しいタブ画面から目的のページを探して開き直せるようにします。

| Permission         | English justification                                                                                                                   | 日本語の説明                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `tabs`             | Read open tab titles and URLs for the dashboard, search, and folder picker. Switch to a selected tab or close it at the user's request. | 開いているタブのタイトルと URL を一覧・検索・保存候補に表示し、操作に応じてタブを切り替えたり閉じたりします。 |
| `sessions`         | List recently closed tabs and windows and restore the session the user selects.                                                         | 最近閉じたタブやウィンドウを表示し、選ばれたセッションを復元します。                                          |
| `bookmarks`        | Read the bookmark tree for the bookmarks bar and search results. Saved folders are managed separately.                                  | ブックマークバーの表示と検索のためにブックマークを読み取ります。拡張独自のフォルダーは別に管理します。        |
| `history`          | Search browser history for pages matching text entered in the new tab search box.                                                       | 新しいタブの検索欄に入力された語句と一致するページを閲覧履歴から探します。                                    |
| `topSites`         | Show the browser's frequently visited sites on the dashboard.                                                                           | ブラウザが返す、よく見るサイトを一覧表示します。                                                              |
| `storage`          | Save user-created folders, their page titles and URLs, and folder display preferences locally.                                          | 作成したフォルダー、ページ名と URL、フォルダーの表示設定をローカルに保存します。                              |
| `favicon` (Chrome) | Request site icons from Chrome's built-in favicon endpoint to identify pages in lists.                                                  | Chrome 内蔵の favicon 機能からアイコンを取得し、一覧内のページを見分けやすくします。                          |

**Remote code:** The extension runs JavaScript bundled in the submitted package. Site icons are images. The manifest requests no host permissions.

**Listing links:** Use the [public privacy policy](https://github.com/ergofriend/new-tab-lineup/blob/main/docs/PRIVACY_POLICY.md) after it is published and [GitHub Issues](https://github.com/ergofriend/new-tab-lineup/issues) for support. Review data-use declarations against the policy for the specific browser build.
