import { describe, expect, test } from "bun:test";
import { createElement, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import PopupFooter from "./components/PopupFooter.tsx";

function findButton(node) {
  if (!isValidElement(node)) return null;
  if (node.type === "button") return node;
  const children = node.props.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = findButton(child);
    if (found) return found;
  }
  return null;
}

describe("popup footer", () => {
  test("shows the version and a What's new button", () => {
    const html = renderToStaticMarkup(createElement(PopupFooter, { version: "2.0.4", onOpenWhatsNew: () => {} }));
    expect(html).toContain("Lingon 2.0.4");
    expect(html).toContain('<button type="button"');
    expect(html).toContain("What’s new");
  });

  test("the button opens What's new", () => {
    let opened = 0;
    const button = findButton(PopupFooter({ version: "2.0.4", onOpenWhatsNew: () => { opened += 1; } }));
    button?.props.onClick();
    expect(opened).toBe(1);
  });
});
