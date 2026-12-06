import { useLayoutEffect } from "react";
import "./admin-theme.css";

/** Root scope also themes dialogs/toasts rendered through React portals. */
export function useAdminTheme(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    document.documentElement.setAttribute("data-admin-workspace", "");
    return () => document.documentElement.removeAttribute("data-admin-workspace");
  }, [active]);
}
