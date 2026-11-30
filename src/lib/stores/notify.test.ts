import { describe, it, expect } from "vitest";
import { skippedMessage } from "./notify";

describe("skippedMessage", () => {
  it("names a single skipped item", () => {
    expect(skippedMessage(["Private"])).toContain(
      "1 item could not be read and was skipped: Private."
    );
  });

  it("lists the first three and counts the rest", () => {
    const msg = skippedMessage(["a", "b", "c", "d", "e"]);
    expect(msg).toContain("5 items could not be read and were skipped: a, b, c and 2 more.");
  });
});
