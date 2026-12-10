/** Ordering lives at /menu (the restaurants; a room link is /menu?id=<code>)
 *  and /restaurant/<id> (one restaurant's menu); /r/<code> is the older
 *  sticker form, redirected to /menu. */
export const isMenuPath = (pathname) =>
  pathname === "/menu" || pathname.startsWith("/restaurant/") || pathname.startsWith("/r/");

/** Pages with the bottom search-and-categories dock: a restaurant's menu. */
export const hasDock = (pathname) => pathname.startsWith("/restaurant/");
