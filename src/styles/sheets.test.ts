/**
 * THE GUESTS' PAGES READ TOKENS, NOT LITERALS.
 *
 * A look (a built-in skin, a skin package, the owner's held accent) reaches the guests' pages only through tokens, so
 * a type size, a corner, a weight, a face or a colour written as a literal in their styles is one a look can never
 * move. This reads every style string of the guests' pages and the café's own frame drawings and refuses one. The
 * e-mail's preview (`GuestEmail.tsx`, the demo's picture of Adminium's mail) is not a page of the surface, and the skin
 * tests' sample skin (`skin/testing.ts`) is a skin's tokens, not the page's.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const DIRS = ["src/guests", "src/skin"];
const files = DIRS.flatMap((d) => readdirSync(join(process.cwd(), d)).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && f !== "GuestEmail.tsx" && f !== "demoPort.ts" && f !== "testing.ts").map((f) => join(d, f)));

/** What may stay literal, and why. */
const ALLOWED: { file: string; text: string; why: string }[] = [
  { file: "src/guests/ManageBooking.tsx", text: "border-radius:3px", why: "the cancel sheet's grabber, a 5px bar: a shape, not a corner a look sets" },
];

const RULES: [string, RegExp][] = [
  ["a type size", /font-size:\s*\d/g],
  ["a corner", /border-radius:\s*\d[^;'"]*/g],
  ["a weight", /font-weight:\s*\d/g],
  ["a face", /font-family:\s*['"]/g],
  ["a colour", /#[0-9a-fA-F]{3,8}\b(?![-\w])|rgba?\(/g],
];

describe("the guests' pages' styles", () => {
  it("found the files to read", () => {
    expect(files.length).toBeGreaterThan(6);
  });
  for (const [what, rule] of RULES) {
    it(`write no ${what} as a literal`, () => {
      const found: string[] = [];
      for (const f of files) {
        const src = readFileSync(join(process.cwd(), f), "utf8");
        for (const m of src.matchAll(rule)) {
          if (ALLOWED.some((a) => a.file === f && m[0].startsWith(a.text))) continue;
          found.push(`${f}: ${m[0]}`);
        }
      }
      expect(found).toEqual([]);
    });
  }
});
