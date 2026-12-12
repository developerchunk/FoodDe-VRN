import { createContext, useContext } from "react";

export const BreakfastContext = createContext({
  code: "",
  breakfast: null,
  loading: false,
  refresh: async () => null,
});

/** The room's scheduled breakfast for this morning, if it has one. */
export const useBreakfast = () => useContext(BreakfastContext);
