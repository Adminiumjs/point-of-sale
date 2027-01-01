/** The points to check: whole in every language, about places there are, in the shape Adminium takes. */
import { describe, expect, it } from "vitest";

import { LOCALE_TAGS, type ShippedTag } from "../i18n/locales";
import MANIFEST from "../../manifest.json";
import { POINTS_TO_CHECK } from "./points-to-check";

const { list, repository } = POINTS_TO_CHECK;
const TEXTS = ["title", "does", "why", "choice"] as const;
const words = import.meta.glob<Record<string, string>>("../../translations/{customer,staff,shared}/en-US.json", { eager: true, import: "default" });
const wordsOf = (part: string) => Object.entries(words).find(([path]) => path.includes(`/${part}/`))?.[1] ?? {};
const manifest = MANIFEST as unknown as {
  points: unknown;
  legal: { kinds: string[] };
  emailTemplates: { key: string }[];
  requiredSchema: { tables: { ref: string; columns: { ref: string; maxLength?: number }[] }[] };
};
const column = (name: string) => {
  const [table, ref] = name.split(".");
  return manifest.requiredSchema.tables.find((t) => t.ref === table)?.columns.find((c) => c.ref === ref);
};

/** No fright, and no promise: not what it costs to be wrong, nor that somebody checked it or nobody need to. */
const NEVER = /\bpenalt|\bfines?\b|strafe|\bbu(ß|ss)geld|pénalit|\bamende|\bbøde|\bpokut|غرامة|罚款|罰款|(no|without an?) (lawyer|tax advis|accountant)|(keinen|ohne) (Anwalt|Steuerberat)|guarantee that|legally (safe|compliant)|rechtssicher|—/i;

describe("the points to check", () => {
  it("are each named once, with who to ask, and nothing Adminium does not take", () => {
    expect(list.length).toBeGreaterThan(0);
    expect(list.length).toBeLessThanOrEqual(100);
    expect(new Set(list.map((p) => p.key)).size).toBe(list.length);
    for (const p of list) {
      expect(p.key).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
      expect(Number.isInteger(p.rev) && p.rev >= 1, p.key).toBe(true);
      expect(["lawyer", "tax"], p.key).toContain(p.ask);
      for (const code of p.countries ?? []) expect(code, p.key).toMatch(/^[A-Z]{2}$/);
      expect(Object.keys(p).filter((k) => !["key", "rev", "ask", "countries", "where", ...TEXTS].includes(k)), p.key).toEqual([]);
    }
  });

  it("are written in the eight languages, within the length Adminium takes, with no fright and no promise", () => {
    for (const p of list) {
      for (const field of TEXTS) {
        expect(Object.keys(p[field]).sort(), `${p.key} ${field}`).toEqual([...LOCALE_TAGS].sort());
        for (const tag of LOCALE_TAGS as readonly ShippedTag[]) {
          const text = p[field][tag];
          const at = `${p.key} ${field} ${tag}`;
          expect(text.trim(), at).toBe(text);
          expect(text.length, at).toBeGreaterThan(0);
          expect(text.length, at).toBeLessThanOrEqual(field === "title" ? 120 : 1000);
          expect(text, at).not.toMatch(NEVER);
          if (tag !== "en-US") expect(text, at).not.toBe(p[field]["en-US"]);
        }
      }
    }
  });

  it("are about a text, words, an e-mail or a setting there is", () => {
    for (const p of list) {
      expect((p.where ?? []).length, p.key).toBeLessThanOrEqual(6);
      for (const where of p.where ?? []) {
        const [kind, name = "", key = ""] = where.split(":");
        if (kind === "legal") expect(manifest.legal.kinds, where).toContain(name);
        else if (kind === "email") expect(manifest.emailTemplates.map((t) => t.key), where).toContain(name);
        else if (kind === "setting") expect(column(name), where).toBeDefined();
        else {
          expect(kind, where).toBe("words");
          expect(Object.keys(wordsOf(name)), where).toContain(key);
        }
      }
    }
  });

  it("are in the manifest, suggested to this app's repository", () => {
    expect(manifest.points).toEqual(POINTS_TO_CHECK);
    expect(repository).toBe("https://github.com/Adminiumjs/point-of-sale");
  });

  it("quote the screen and the setting they name as the app names them in each language", () => {
    const all = import.meta.glob<Record<string, string>>("../../translations/staff/*.json", { eager: true, import: "default" });
    const said = (key: string, field: (typeof TEXTS)[number], tag: ShippedTag) => list.find((p) => p.key === key)![field][tag];
    const mode = column("settings.tax_mode") as unknown as { rules: { enumLabels: { labels: { included: Record<string, string> } } } };
    for (const tag of LOCALE_TAGS as readonly ShippedTag[]) {
      const words = Object.entries(all).find(([path]) => path.endsWith(`/${tag}.json`))![1];
      expect(said("legal-notice", "choice", tag), tag).toContain(words["nav.guestLook"]!);
      expect(said("prices-with-tax", "choice", tag), tag).toContain(mode.rules.enumLabels.labels.included[tag]!);
    }
  });

  it("never call this a certified till", () => {
    const till = list.find((p) => p.key === "till-rules")!;
    expect(till.does["en-US"]).toContain("not a certified till");
    expect(till.countries).toBeUndefined();
  });
});
