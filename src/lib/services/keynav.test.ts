import { describe, it, expect, beforeEach } from "vitest";
import { cycleSection, focusSection, moveItem } from "./keynav";

function setup(html: string) {
  document.body.innerHTML = html;
}

const LAYOUT = `
  <aside data-nav-section="sidebar">
    <div data-nav-item tabindex="0" id="cat1"></div>
    <div data-nav-item tabindex="0" id="cat2" data-nav-current></div>
  </aside>
  <div data-nav-section="search"><input data-nav-item id="search" /></div>
  <div data-nav-section="files">
    <div data-nav-item tabindex="0" id="r0"></div>
    <div data-nav-item tabindex="0" id="r1"></div>
    <div data-nav-item tabindex="0" id="r2"></div>
  </div>
`;

const active = () => document.activeElement?.id;

describe("cycleSection", () => {
  beforeEach(() => setup(LAYOUT));

  it("starts at the sidebar and focuses its current item", () => {
    cycleSection(false);
    expect(active()).toBe("cat2");
  });

  it("cycles sidebar → files → search → sidebar", () => {
    focusSection("sidebar");
    cycleSection(false);
    expect(active()).toBe("r0");
    cycleSection(false);
    expect(active()).toBe("search");
    cycleSection(false);
    expect(active()).toBe("cat2");
  });

  it("goes backwards with shift", () => {
    focusSection("sidebar");
    cycleSection(true);
    expect(active()).toBe("search");
  });

  it("skips a section with nothing to focus", () => {
    setup(LAYOUT.replace('<input data-nav-item id="search" />', ""));
    focusSection("files");
    cycleSection(false);
    expect(active()).toBe("cat2");
  });
});

describe("moveItem", () => {
  beforeEach(() => setup(LAYOUT));

  it("moves by one and clamps at the ends", () => {
    const files = document.querySelector('[data-nav-section="files"]')!;
    const r0 = document.getElementById("r0")!;
    const r2 = document.getElementById("r2")!;
    expect(moveItem(files, r0, 1)?.id).toBe("r1");
    expect(moveItem(files, r0, -1)?.id).toBe("r0");
    expect(moveItem(files, r2, 1)?.id).toBe("r2");
    expect(moveItem(files, r0, Infinity)?.id).toBe("r2");
    expect(moveItem(files, r2, -Infinity)?.id).toBe("r0");
  });
});
