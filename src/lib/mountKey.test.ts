import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { configBase } from "../staffConnection.ts";
import { mountBase, mountKey, mountSuffix } from "./mountKey.ts";

const BAKED = "/apps/pos/customer/";
const at = (pathname: string, baked = BAKED) => mountKey("pos-locale", mountBase(baked, pathname));

describe("a storage key per install of the till and the guests' pages", () => {
  it("keeps the old key on the bare mount, so what people chose survives the update", () => {
    expect(at("/apps/pos/customer/")).toBe("pos-locale");
    expect(at("/apps/pos/customer/manage")).toBe("pos-locale");
    expect(at("/apps/pos/staff/kitchen", "/apps/pos/staff/")).toBe("pos-locale");
  });
  it("gives a later install's mount its own key, deep links included, the same on both sides", () => {
    expect(at("/apps/pos/harbour/customer/")).toBe("pos-locale:harbour");
    expect(at("/apps/pos/harbour/customer/gift-card")).toBe("pos-locale:harbour");
    expect(at("/apps/pos/harbour/staff/floor", "/apps/pos/staff/")).toBe("pos-locale:harbour");
    expect(at("/apps/pos/corner/customer/")).not.toBe(at("/apps/pos/harbour/customer/"));
  });
  it("keeps the bare key on a mapped domain, for the demo and a standalone build", () => {
    expect(at("/manage")).toBe("pos-locale");
    expect(at("/demo/point-of-sale/app/", "/demo/point-of-sale/app/")).toBe("pos-locale");
    expect(mountSuffix("/")).toBe("");
  });
  it("finds the same install as the staff side's configBase, on every kind of path", () => {
    const paths = ["/", "/manage", "/apps/pos/customer/", "/apps/pos/customer/manage", "/apps/pos/harbour/customer/", "/apps/pos/harbour/staff/", "/apps/pos/staff/customer/", "/apps/other/harbour/customer/"];
    for (const baked of [BAKED, "/apps/pos/staff/", "/demo/point-of-sale/app/", "/"]) {
      for (const path of paths) expect(mountSuffix(mountBase(baked, path)), `${baked} at ${path}`).toBe(mountSuffix(configBase(baked, path)));
    }
  });
});

describe("the language key", () => {
  // Written bare, it would be shared by every install on the host.
  it("is made by mountKey, never written bare", () => {
    const root = fileURLToPath(new URL("..", import.meta.url));
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
    const keys: string[] = [];
    const bare: string[] = [];
    for (const f of files) {
      const src = readFileSync(join(root, f), "utf8");
      for (const m of src.matchAll(/(mountKey\(\s*)?['"](pos-locale)['"]/g)) (m[1] === undefined ? bare : keys).push(`${f}: ${m[2]!}`);
    }
    expect(bare).toEqual([]);
    expect(keys.map((k) => k.split(": ")[1])).toEqual(["pos-locale"]);
  });
});
