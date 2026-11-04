/** Own every listener, animation frame, observer and GPU resource per page mount. */
export class SceneLifecycle {
  private cleanups: Array<() => void> = [];
  private frames = new Set<number>();
  private disposed = false;

  delay = (callback: () => void, milliseconds: number) => {
    const id = window.setTimeout(() => { if (!this.disposed) callback(); }, milliseconds);
    this.onCleanup(() => window.clearTimeout(id));
    return id;
  };

  onCleanup = (cleanup: () => void) => { this.cleanups.push(cleanup); };

  private listen(target: EventTarget, type: string, callback: EventListener, options?: AddEventListenerOptions) {
    target.addEventListener(type, callback, options);
    this.onCleanup(() => target.removeEventListener(type, callback, options));
  }

  onWindow = (type: string, callback: EventListener, options?: AddEventListenerOptions) => {
    this.listen(window, type, callback, options);
  };

  onDocument = (type: string, callback: EventListener, options?: AddEventListenerOptions) => {
    this.listen(document, type, callback, options);
  };

  observer = (callback: IntersectionObserverCallback, options?: IntersectionObserverInit) => {
    if (typeof IntersectionObserver === "undefined") {
      return { observe: (element: Element) => element.classList.add("in"), unobserve: () => undefined };
    }
    const observer = new IntersectionObserver(callback, options);
    this.onCleanup(() => observer.disconnect());
    return observer;
  };

  frame = (callback: FrameRequestCallback) => {
    if (this.disposed) return 0;
    const id = requestAnimationFrame((time) => {
      this.frames.delete(id);
      if (!this.disposed) callback(time);
    });
    this.frames.add(id);
    return id;
  };

  manageScene(scene: SceneResource, renderer: RendererResource) {
    this.onCleanup(() => {
      const resources = new Set<Disposable>();
      scene.traverse((object) => {
        if (object.geometry) resources.add(object.geometry);
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          if (!material) continue;
          resources.add(material);
          for (const value of Object.values(material)) {
            if (value && typeof value === "object" && "isTexture" in value && "dispose" in value && typeof value.dispose === "function") {
              resources.add(value as Disposable);
            }
          }
        }
      });
      resources.forEach((resource) => resource.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    });
  }

  dispose() {
    this.disposed = true;
    this.frames.forEach(cancelAnimationFrame);
    this.frames.clear();
    this.cleanups.reverse().forEach((cleanup) => cleanup());
    this.cleanups = [];
  }
}

interface Disposable { dispose(): void }
interface RendererResource extends Disposable { forceContextLoss(): void }
interface SceneResource {
  traverse(callback: (object: {
    geometry?: Disposable;
    material?: (Disposable & Record<string, unknown>) | Array<Disposable & Record<string, unknown>>;
  }) => void): void;
}
