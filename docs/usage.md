# Using New Tab Lineup

[日本語](usage.ja.md) · [Overview](../README.md)

## Find a page

Type part of a title or URL in the search bar at the top of the new tab. It searches open tabs, recently closed tabs, bookmarks, and history. Use ↑ and ↓ to select a match, then press Enter to open it. If you see **Searching history…**, wait for the page you want to appear. A result that arrives later never opens automatically.

![Results for “Search” with labels showing where each match came from](images/search-dark.png)

## Browse bookmark folders

Organize your bookmarks in the browser. New Tab Lineup shows individual bookmarks on the top bar and gives each folder directly under a bookmark root its own card.

- Scroll inside a card. Once you've scrolled past the first row, use the up arrow in the lower right to return that card to the top. With the list focused, Home and End jump to the beginning and end.
- Click the heading or empty space in a card to expand it. Click a subfolder row to open that subfolder directly. You can also focus a heading or subfolder and press Enter or Space.
- Hover over the heading or focus it to see the full path. The **…** menu on the right also shows the path.

![Three folder cards with a back-to-top button on the first card](../store-assets/chrome/en/03-folders.png)

### Search inside a folder

The expanded folder has its own **Search this folder** field. Click the magnifying glass or press `/` to focus it. Type part of a title or URL to filter the current level across all pages. Press Enter to open the first match. Clear the field to see the whole folder again.

To search inside several folders at once, close the expanded folder and use the search bar on the overview. Both search fields include bookmarks outside the visible rows, which the browser's Find command can miss.

### Move between pages

Read down the left column, then continue at the top of the next column. The expanded view uses three columns at full width and one or two in narrower windows. A horizontal line separates pages as you scroll. The last page keeps its full height, so even a single remaining item can sit at the top left.

![Engineering folder open to References with a local search field and two page indicators below](../store-assets/chrome/en/04-expanded-folder.png)

- **One page** — All items fit, so the controls below the folder stay hidden.
- **Two to five pages** — Select a dot to jump to that page. The short bar marks your current page.
- **Six or more pages** — Use the up and down arrows beside the page number to go back or forward.

In [Settings](#display-settings), find **Expanded folder scrolling**. **Snap on** moves one screen at a time with the mouse wheel or Page Up and Page Down. **Snap off** lets you stop anywhere. The same page controls work in both modes. The number of items per page depends on the window size and whether URLs are visible.

### Go back

Select a subfolder to go deeper. The current folder appears in bold at the end of the path. Select an earlier folder to return to it, or open **…** in the path to see hidden levels. When the search field is inactive, ← goes up one level.

Select **×**, click outside the dialog, or press Esc to return to your place in the original card.

## Open several links

Select **…** on a card or beside the folder search field, then **Open direct links**. With a filter applied, choose **Open matching links**. The count includes links on other pages of the current folder and excludes subfolders and blocked URLs.

For 10 or more links, you can confirm or cancel first. Up to 50 links open in bookmark order, five at a time. Stopping leaves any tabs already opened in place. While the browser refreshes your bookmarks, the action is unavailable. If the selected links change during a refresh, New Tab Lineup stops opening further tabs.

The extension opens web links, local files, and browser pages using `about:`, `chrome:`, `edge:`, or `brave:`. Bookmarks with other schemes remain visible as disabled links in cards and on the top bar. The overview search skips these bookmarks and history entries with unsupported schemes.

If the browser blocks a local file, choose **Copy URL** in the notification. If clipboard access is denied, focus the read-only field to select the addresses and copy them manually. Press Esc to dismiss the notification.

## Display settings

Click the gear in the upper right to see three style cards and your current settings. Click a card, or press Tab to reach the cards and use the arrow keys to select one. The controls below and the new tab page update immediately.

![Settings with Compact selected, three rows per bookmark folder and page snapping on](../store-assets/chrome/en/05-settings.png)

Under **Tabs and sites**, choose how many rows to show and whether to show open tabs. Under **Bookmarks**, set the rows per folder and how expanded folders scroll. **General** at the bottom contains URL visibility, theme, and display language.

| Style             | Tab and site rows                                     | Rows per folder | Expanded folder scrolling |
| ----------------- | ----------------------------------------------------- | --------------- | ------------------------- |
| Compact (default) | Up to 5                                               | 3               | Snap on                   |
| Roomy             | 5–12, based on the number of frequently visited sites | 5               | Snap off                  |
| Custom            | Up to 5, Auto, or All                                 | 3, 5, or 10     | Snap on or off            |

The selected card follows your row counts and [expanded folder scrolling](#move-between-pages). For example, changing the folder row count from 3 to 5 in **Compact** selects **Custom**. Changing it back to 3 selects **Compact** again.

**Custom** becomes available when you choose a combination that differs from both presets. It remembers one layout. Choose **Custom** to restore it after trying another style.

**Show URLs** displays addresses under page titles on the overview and in expanded folders. Hover to preview a hidden or truncated URL. The top bar and keyboard focus always show the full URL in a preview.

**Show URLs**, **Theme**, **Display language**, and **Show open tabs** stay the same when you switch styles. Choose Light, Dark, or Use system setting (the default) for the theme. The page supports English and Japanese. Address bar suggestions follow the browser language.

## Previously saved folders

Folders saved by earlier versions stay on this device. They are not automatically migrated to browser bookmarks. Open **Previously saved folders** below the cards to inspect them. Check the storage source and contents when names match. Deleting a folder after confirmation permanently removes only that saved folder. Browser bookmarks are unaffected.
