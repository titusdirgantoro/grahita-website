import { useLayoutEffect, useRef } from "react";

/** Animate navigation without remounting the outlet or resetting form state.
 * Pathname changes replay the entrance; query filters and data refreshes do not.
 * The shell only fades so fixed/sticky descendants keep their containing block.
 */
export function useContentEntrance(pathname: string) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof element.animate !== "function" || typeof window.matchMedia !== "function") return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (preference.matches) return;

    // Production CSS minifiers may rewrite 280ms as .28s. Web Animations
    // always expects milliseconds, so preserve the unit when reading tokens.
    const token = getComputedStyle(element).getPropertyValue("--motion-page").trim();
    const duration = (Number.parseFloat(token) * (token.endsWith("s") && !token.endsWith("ms") ? 1000 : 1)) || 280;
    const animation = element.animate([{ opacity: 0.45 }, { opacity: 1 }], {
      duration,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    });
    const cancel = () => animation.cancel();
    const onPreference = () => { if (preference.matches) cancel(); };
    preference.addEventListener("change", onPreference);
    element.addEventListener("pointerdown", cancel, { once: true });
    element.addEventListener("focusin", cancel, { once: true });
    return () => {
      cancel();
      preference.removeEventListener("change", onPreference);
      element.removeEventListener("pointerdown", cancel);
      element.removeEventListener("focusin", cancel);
    };
  }, [pathname]);

  return ref;
}
