import { applyTheme, readTheme } from './newtab/theme';

// A classic script in <head> applies the saved palette before the first paint.
export default defineUnlistedScript(() => {
  applyTheme(readTheme());
});
