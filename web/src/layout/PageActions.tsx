import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The page header row is drawn by Header; a view puts its own buttons there through this slot.
const SlotContext = createContext<HTMLElement | null>(null);
export const PageActionsSlot = SlotContext.Provider;

export function PageActions({ children }: { children: ReactNode }) {
  const el = useContext(SlotContext);
  return el ? createPortal(children, el) : null;
}
