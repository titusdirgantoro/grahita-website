import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useContentEntrance } from "./useContentEntrance";

function Fixture({ path, filter = "" }: { path: string; filter?: string }) {
  const ref = useContentEntrance(path);
  const [value, setValue] = useState("");
  return <div ref={ref}><input aria-label="Catatan" value={value} onChange={(e) => setValue(e.target.value)} /><p>{filter}</p></div>;
}

function browser(reduced = false) {
  const cancel = vi.fn();
  const animate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => ({ cancel }));
  const media = { matches: reduced, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("matchMedia", vi.fn(() => media));
  Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animate });
  return { animate, cancel, media };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
});

it("preserves typed data and focus when filters update without replaying the route entrance", () => {
  const { animate } = browser();
  const { rerender } = render(<Fixture path="/pesanan" />);
  const input = screen.getByRole("textbox");
  input.focus();
  fireEvent.change(input, { target: { value: "Catatan belum disimpan" } });
  rerender(<Fixture path="/pesanan" filter="draft" />);
  expect(animate).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(input);
  expect((input as HTMLInputElement).value).toBe("Catatan belum disimpan");
});

it("cancels the previous animation on rapid navigation and on unmount", () => {
  const { animate, cancel } = browser();
  const { rerender, unmount } = render(<Fixture path="/" />);
  rerender(<Fixture path="/katalog" />);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(animate).toHaveBeenCalledTimes(2);
  unmount();
  expect(cancel).toHaveBeenCalledTimes(2);
});

it("skips motion when reduced motion is enabled and cancels when enabled mid-animation", () => {
  const { animate, cancel, media } = browser(true);
  const { rerender } = render(<Fixture path="/" />);
  expect(animate).not.toHaveBeenCalled();
  media.matches = false;
  rerender(<Fixture path="/katalog" />);
  expect(animate).toHaveBeenCalledOnce();
  media.matches = true;
  media.addEventListener.mock.calls[0][1]();
  expect(cancel).toHaveBeenCalledOnce();
});

it("shows content normally when Web Animations is unavailable", () => {
  render(<Fixture path="/" />);
  expect(screen.getByRole("textbox")).toBeTruthy();
});

it.each(["280ms", ".28s"])("keeps the same duration for CSS time token %s", (token) => {
  const { animate } = browser();
  vi.spyOn(window, "getComputedStyle").mockReturnValue({ getPropertyValue: () => token } as unknown as CSSStyleDeclaration);
  render(<Fixture path="/" />);
  expect(animate.mock.calls[0][1]).toMatchObject({ duration: 280 });
  vi.restoreAllMocks();
});
