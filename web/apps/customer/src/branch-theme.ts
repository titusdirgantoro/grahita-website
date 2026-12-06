import { useLayoutEffect } from "react";
import "./branch-theme.css";

/** Keep workspace tokens out of the supplied public pages. */
export function useBranchTheme(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    document.documentElement.dataset.branchWorkspace = "";
    return () => { delete document.documentElement.dataset.branchWorkspace; };
  }, [active]);
}
