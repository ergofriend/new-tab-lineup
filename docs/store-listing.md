# Store listing copy

Use **New Tab Lineup** as the listing name in both languages. The descriptions below apply to Chrome and Firefox.

## English

### Short description

Find tabs, bookmarks, and history from a new tab. Browse bookmark folders and open their links together.

### Full description

Remember a page about Kyoto, but can't remember whether you bookmarked it or left it open? Open a new tab and type part of its title or address. Each result tells you where it came from. Use the arrow keys to choose a page and press Enter to switch to it, reopen it, or visit it again.

See open tabs, recently closed tabs, frequently visited sites, and your bookmarks bar at a glance. On Firefox, you can also adjust the number of frequently visited sites.

Choose Compact for shorter lists and page snapping, or Roomy for more rows and free scrolling. Mix and match the settings to create a custom layout. You can return to it after trying either preset. Showing or hiding URLs leaves your layout selected.

Choose 3, 5 or 10 visible rows per bookmark card. Scroll through each card independently and use the up arrow to return to the top. Click a heading, empty card space or a subfolder to expand it.

Search the current folder or jump between pages with the controls below it. Scroll freely or snap to one page at a time. Use the folder path to go back. Open one link or up to the first 50 links directly in the current folder. You’ll be asked to confirm for 10 or more links. Use your browser to manage bookmarks.

The interface is available in English and Japanese. Preferences stay in your browser profile. No account is required.

## 日本語

### 短い説明

開いているタブ、最近閉じたページ、ブックマーク、閲覧履歴をまとめて検索。ブックマークフォルダーのリンクを一度に開けます。

### 詳しい説明

「京都について調べたページ、ブックマークしたかな、それともまだ開いていたかな？」そんなときは、新しいタブでタイトルや URL の一部を入力してください。検索結果には、タブ、最近閉じたページ、ブックマーク、履歴のどこで見つかったかが表示されます。矢印キーで選んで Enter を押すと、そのページに戻れます。

新しいタブには、開いているタブ、最近閉じたタブ、よく見るサイト、ブックマークバーが並びます。Firefox では、よく見るサイトの表示件数も調整できます。

「コンパクト」は行数を抑え、拡大したフォルダーを1ページずつ送れます。「ゆったり」は一度に多くの行を表示し、好きな位置でスクロールを止められます。行数やスクロールを自分好みに組み合わせたら、別のスタイルを試した後も「カスタム」で元に戻せます。URL の表示を切り替えても、選んだスタイルは変わりません。

ブックマークのカードは1枚ずつスクロールできます。表示行数は3行、5行、10行から選べます。右下の上矢印で、そのカードの先頭に戻れます。見出しや余白をクリックすると、フォルダーを大きく表示できます。子フォルダーも行をクリックして直接開けます。

拡大したフォルダー内を検索したり、下のボタンでページを移動したりできます。スクロールは自由に止めるか、1ページずつ送るかを選べます。前の階層にはパンくずリストから戻れます。リンクは個別に開くことも、今の階層の先頭50件までをまとめて開くこともできます。10件以上の場合は開く前に確認します。ブックマークの管理はブラウザで行います。

表示言語は日本語と英語から選べます。設定はお使いのブラウザに保存され、アカウント登録は不要です。

## Chrome reviewer fields

**Single purpose (English)** — Find and reopen pages from browser records and bookmark folders on the new tab page.

**単一目的（日本語）** — ブラウザのタブや履歴、ブックマークフォルダーから目的のページを探して開き直せるようにします。

| Permission         | English justification                                                                  | 日本語の説明                                                                         |
| ------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `tabs`             | Read, switch to and close tabs at the user’s request.                                  | タブの一覧表示、切り替え、終了に使用します。                                         |
| `sessions`         | List recently closed tabs and windows and restore the session the user selects.        | 最近閉じたタブやウィンドウを表示し、選ばれたセッションを復元します。                 |
| `bookmarks`        | Read bookmarks for the bar, folder cards, and search.                                  | バー、フォルダー一覧、検索のためにブックマークを読み取ります。                       |
| `history`          | Search browser history for pages matching text entered in the new tab search box.      | 新しいタブの検索欄に入力された語句と一致するページを閲覧履歴から探します。           |
| `topSites`         | Show the browser's frequently visited sites on the dashboard.                          | ブラウザが返す、よく見るサイトを一覧表示します。                                     |
| `storage`          | Store display preferences and access or delete previously saved folders locally.       | 表示設定の保存と、端末に残る旧フォルダーの閲覧・削除に使います。                     |
| `favicon` (Chrome) | Request site icons from Chrome's built-in favicon endpoint to identify pages in lists. | Chrome 内蔵の favicon 機能からアイコンを取得し、一覧内のページを見分けやすくします。 |

**Remote code:** The extension runs JavaScript bundled in the submitted package. Site icons are images. The manifest requests no host permissions.

**Listing links:** Use the [public privacy policy](https://github.com/ergofriend/new-tab-lineup/blob/main/docs/PRIVACY_POLICY.md) after it is published and [GitHub Issues](https://github.com/ergofriend/new-tab-lineup/issues) for support. Review data-use declarations against the policy for the specific browser build.
