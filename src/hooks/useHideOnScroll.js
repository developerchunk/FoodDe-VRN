import { useEffect, useState } from "react";

/**
 * True while the reader is scrolling down the page, false once they scroll
 * back up or are near the top -- the usual rule for a bar that gets out of
 * the way while reading and comes back when wanted.
 *
 * Small movements are ignored, so a finger resting on the screen does not
 * make the bar flicker; the direction is judged only once the page has
 * moved `travel` pixels from where it was last judged.
 *
 * `content` is for a bar with something tall above it (a restaurant's card):
 * the content that follows the bar. The bar may only hide once that content
 * has scrolled up under the header -- before then the bar's own place in the
 * page is still on screen, and sliding the bar away would leave a hole there.
 */
export function useHideOnScroll({ near = 120, travel = 12, content = null } = {}) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let anchor = window.scrollY;
    let frame = 0;

    const judge = () => {
      frame = 0;
      const y = window.scrollY;
      const header = document.querySelector(".site-header")?.offsetHeight ?? 0;
      const stillInPlace = content?.current && content.current.getBoundingClientRect().top > header;
      if (y < near || stillInPlace) {
        setHidden(false);
        anchor = y;
      } else if (Math.abs(y - anchor) >= travel) {
        setHidden(y > anchor);
        anchor = y;
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(judge);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [near, travel, content]);

  return hidden;
}
