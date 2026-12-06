import { useLayoutEffect } from "react";
import { SceneLifecycle } from "./scene-lifecycle";
import { mountLandingDOM } from "./landing-dom.js";

type ThreeWindow = Window & { THREE?: unknown };
let threePromise: Promise<unknown> | undefined;

function loadThree() {
  if ((window as ThreeWindow).THREE) return Promise.resolve((window as ThreeWindow).THREE);
  if (!threePromise) {
    threePromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/branch-design/three-r128.min.js";
      script.async = true;
      script.onload = () => resolve((window as ThreeWindow).THREE);
      script.onerror = () => { script.remove(); threePromise = undefined; reject(new Error("Three.js unavailable")); };
      document.head.append(script);
    });
  }
  return threePromise;
}

/** Styles and effects exist only while a public page is mounted. */
export function usePublicPage(kind: "landing" | "login") {
  useLayoutEffect(() => {
    let active = true;
    const lifecycle = new SceneLifecycle();
    const previousTitle = document.title;
    document.documentElement.dataset.publicPage = kind;
    document.title = kind === "login" ? "Grahita — Portal Cabang" : "Portal Cabang · Grahita Indonesia";
    if (kind === "landing") mountLandingDOM(lifecycle);
    // jsdom / browsers without WebGL still get the fully functional page and form.
    if (typeof WebGLRenderingContext !== "undefined") {
      void Promise.all([
        loadThree(),
        kind === "login" ? import("./login-scene.js") : import("./landing-scene.js"),
      ]).then(([three, scene]) => {
        if (active) scene.mountScene(three, lifecycle);
      }).catch(() => {
        if (active) document.documentElement.classList.add("no-webgl");
      });
    } else document.documentElement.classList.add("no-webgl");
    return () => {
      active = false;
      lifecycle.dispose();
      delete document.documentElement.dataset.publicPage;
      document.documentElement.classList.remove("no-webgl");
      document.title = previousTitle;
    };
  }, [kind]);
}
