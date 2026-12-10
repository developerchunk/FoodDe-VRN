/** Ordering lives at /menu (the kitchens; a room link is /menu?id=<code>) and
 *  /kitchen/<id> (one kitchen's menu); /r/<code> is the older sticker form,
 *  redirected to /menu. */
export const isMenuPath = (pathname) =>
  pathname === "/menu" || pathname.startsWith("/kitchen/") || pathname.startsWith("/r/");

/** Pages with the bottom search-and-categories dock: a kitchen's menu. */
export const hasDock = (pathname) => pathname.startsWith("/kitchen/");
