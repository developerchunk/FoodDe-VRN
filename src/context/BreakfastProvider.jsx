import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { fetchBreakfast } from "../lib/breakfast";
import { normaliseRoomCode, useProperty } from "../utils/property";
import { BreakfastContext } from "./breakfast-context";

/* Breakfast opens and closes by the clock, and someone else in the room may
   order it, so the answer is asked for again while the page is open. */
const REFRESH_MS = 60_000;

/**
 * Whether the guest's room has breakfast scheduled this morning.
 *
 * Asked with the room code the moment it is known -- straight from the link
 * on a fresh scan, without waiting for the room's name to resolve -- so a
 * guest scanning in the breakfast hours is taken to the breakfast page before
 * the ordinary menu has finished loading.
 */
export function BreakfastProvider({ children }) {
  const { search, pathname } = useLocation();
  const house = useProperty();
  const fromLink =
    new URLSearchParams(search).get("id") || pathname.match(/^\/r\/([A-Za-z0-9]+)/)?.[1] || "";
  const linked = /^[A-Za-z0-9]+$/.test(fromLink) ? normaliseRoomCode(fromLink) : "";
  const code = linked || house.addressId || "";

  const [state, setState] = useState({ code: "", breakfast: null });
  const run = useRef(0);

  const refresh = useCallback(async () => {
    if (!code) return null;
    const id = ++run.current;
    const breakfast = await fetchBreakfast(code);
    if (id === run.current) setState({ code, breakfast });
    return breakfast;
  }, [code]);

  useEffect(() => {
    if (!code) return undefined;
    refresh();
    const tick = () => document.visibilityState === "visible" && refresh();
    const t = setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [code, refresh]);

  const value = useMemo(
    () => ({
      /* the room this answer is for; an answer for another room is not shown */
      code,
      breakfast: state.code === code ? state.breakfast : null,
      loading: Boolean(code) && state.code !== code,
      refresh,
    }),
    [code, state, refresh],
  );

  return <BreakfastContext.Provider value={value}>{children}</BreakfastContext.Provider>;
}
