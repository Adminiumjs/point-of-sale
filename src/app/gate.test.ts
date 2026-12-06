import { describe, expect, it } from "vitest";

import { GATE, gateFromSurface } from "./gate.ts";

describe("the guests' pages' gate", () => {
  it("is set from the served surface and moved by a refusal", () => {
    gateFromSurface(null);
    expect(GATE.now()).toBeNull();
    gateFromSurface({ id: "main", name: null, audience: "open", open: false, primary: null });
    expect(GATE.now()).toBe("closed");
    gateFromSurface({ id: "main", name: null, audience: "open", open: true, primary: null });
    expect(GATE.now()).toBeNull();
    GATE.refused("not-member");
    expect(GATE.now()).toBe("not-member");
    GATE.set(null);
  });
});
