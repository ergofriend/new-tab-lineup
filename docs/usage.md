# Using New Tab Lineup

## Find a page

Type part of a title or URL. In the search box, use the up and down arrows to select a match, then press Enter to open it. If you see **Searching history…**, wait for a match before pressing Enter. A result that arrives later never opens automatically.

![Matching pages for the query “Search”](images/search-dark.png)

## Browse bookmark folders

Manage bookmarks in your browser. The top bar shows individual bookmarks. Each folder directly under a bookmark root gets its own card.

- Click a card heading or empty space in the card to expand that folder. Click anywhere on a subfolder row to open that subfolder directly. With a heading or subfolder focused, press Enter or Space.
- The dialog stays the same size as you browse and search. At its full width of 768 px, it uses three columns even for a single bookmark. Narrow windows use one or two columns. Read down each column from left to right. A horizontal line marks the start of each new page.
- Select **×**, click outside the dialog, or press Escape to return to your place in the original card.
- Select a subfolder in the dialog to go deeper. The path ends with the current folder in bold. Select a folder in the path to jump back to it, or open **…** to see intermediate folders. The left arrow key goes up one level when you're outside the search field.
- Hover over a folder name or focus the card heading to see the full path. You can also select **…** on the right of a card or beside the search field in the expanded view.
- Scroll inside a card. After one row, an up arrow appears in the lower right. It returns just that card to the top. With the list focused, press Home or End to jump to the first or last item.
- In the expanded view, use **Search this folder** to filter the current level by title or URL. Press `/` to focus the search field. The main search box on the overview searches across folders. Both searches include bookmarks outside the visible rows, which the browser’s Find command can miss.

![Three bookmark folders with a back-to-top button on the first card](../store-assets/chrome/en/03-folders.png)

Select **…** on a card or in the expanded view, then **Open direct links**. If you searched within the folder, **Open matching links** opens only the matches. The count includes links outside the visible rows and skips subfolders and blocked URLs.

With 10 or more links, you can confirm or cancel first. Up to 50 links open in bookmark order, five at a time. Stopping leaves any tabs already opened in place.

While the browser refreshes your bookmarks, the button is unavailable. If the selected links change during a refresh, New Tab Lineup stops opening further tabs.

The extension opens web links, local files, and browser pages using `about:`, `chrome:`, `edge:`, or `brave:`. Bookmarks with other schemes remain visible in cards and on the top bar as disabled links. The overview search skips those bookmarks and history entries with unsupported schemes.

If the browser blocks a local file, select **Copy URL** in the notification to copy its address. If clipboard access is denied, focus the read-only field to select the addresses and copy them manually. Press Escape to dismiss it.

## Display settings

- **Display language** switches all open New Tab Lineup pages between Japanese and English. Address bar suggestions follow the browser language.
- **Theme** applies to all New Tab Lineup tabs in this browser profile. Choose Light, Dark, or Use system setting (the default).
- **Show URLs** displays addresses under page titles on the overview and in expanded folders. Hover to preview a hidden or truncated URL. Bookmarks on the top bar and keyboard focus always show the full URL. Press Escape to dismiss the preview.
- **Expanded folder scrolling** defaults to **Normal** for continuous scrolling. Choose **Snap to page** to move one screen at a time. The page number appears beside the item count when there is more than one page. Use the mouse wheel or Page Up and Page Down. The number of items per page depends on the window size and whether URLs are visible.
- **Rows per folder card** sets the overview cards to 3, 5 (default), or 10 rows. Previous settings of 0 and All display 5 and 10 rows respectively.

## Previously saved folders

Folders saved by earlier versions stay on this device. They are not automatically migrated to browser bookmarks. Open **Previously saved folders** below the cards to inspect them. Check the storage source and contents when names match. Deleting a folder after confirmation permanently removes only that saved folder. Browser bookmarks are unaffected.
