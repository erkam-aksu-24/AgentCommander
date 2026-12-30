// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { Menu } from "./Menu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, host: HTMLElement, outside: HTMLButtonElement;
/** What was picked, and the element that had the focus at that moment. */
let picked: { label: string; focus: Element | null }[];

const trigger = () => host.querySelector<HTMLButtonElement>("[aria-haspopup=menu]")!;
const items = () => [...host.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
const focused = () => document.activeElement?.textContent;
const press = (key: string) => act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
const click = (b: HTMLElement) => act(() => { b.click(); });

beforeEach(() => {
  picked = [];
  host = document.body.appendChild(document.createElement("div"));
  outside = document.body.appendChild(document.createElement("button"));
  root = createRoot(host);
  const item = (label: string) => ({ label, onSelect: () => { picked.push({ label, focus: document.activeElement }); } });
  act(() => { root.render(<Menu label="menu" items={["A", "B", "C"].map(item)} />); });
  click(trigger());
});
afterEach(() => { act(() => { root.unmount(); }); document.body.replaceChildren(); });

test("opens with the focus on the first item", () => {
  expect(trigger().getAttribute("aria-expanded")).toBe("true");
  expect(items().map(b => b.textContent)).toEqual(["A", "B", "C"]);
  expect(focused()).toBe("A");
});

test("arrow keys, Home and End move the focus and wrap around", () => {
  const steps = [["ArrowDown", "B"], ["End", "C"], ["ArrowDown", "A"], ["ArrowUp", "C"], ["Home", "A"]] as const;
  for (const [key, to] of steps) {
    press(key);
    expect(focused(), key).toBe(to);
  }
});

test.each(["Escape", "Tab"])("%s closes the menu and gives the focus back to the button", key => {
  press(key);
  expect(items()).toEqual([]);
  expect(trigger().getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger());
});

test("a press elsewhere closes the menu and keeps its own focus", () => {
  outside.focus();
  act(() => { for (const type of ["pointerdown", "mousedown"]) outside.dispatchEvent(new MouseEvent(type, { bubbles: true })); });
  expect(items()).toEqual([]);
  expect(document.activeElement).toBe(outside);
});

test("a picked item runs once, after the focus is back on the button", () => {
  click(items()[1]!);
  expect(picked).toEqual([{ label: "B", focus: trigger() }]);
  expect(items()).toEqual([]);
});
