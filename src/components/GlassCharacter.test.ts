// Copyright (c) 2026 the Perseva authors.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { bodyPath, carriedMood, EVEN_TEMPERAMENT, GLASS_MOODS, GlassCharacter, roleLook, temperamentWords } from "./GlassCharacter";

const draw = (props: Parameters<typeof GlassCharacter>[0] = {}) => renderToStaticMarkup(createElement(GlassCharacter, props));

describe("the glass character", () => {
  it("draws every mood from code alone: no picture, and each with its own class to move by", () => {
    for (const mood of GLASS_MOODS) {
      const svg = draw({ mood });
      expect(svg, mood).toContain(`class="gc gc-${mood}"`);
      expect(svg, mood).not.toContain("<image");
      expect(svg, mood).toContain('class="gc-heart"');
    }
  });

  it("gives each mood something of its own to show", () => {
    expect(draw({ mood: "thinking" })).toContain("gc-idea");
    expect(draw({ mood: "searching" })).toContain("gc-lens");
    expect(draw({ mood: "working" })).toContain("gc-key");
    expect(draw({ mood: "straining" })).toContain("gc-sweat");
    expect(draw({ mood: "asking" })).toContain("gc-question");
    expect(draw({ mood: "done" })).toContain("gc-check");
    expect(draw({ mood: "celebrating" })).toContain("gc-confetti");
    expect(draw({ mood: "proud" })).toContain("gc-glint");
    expect(draw({ mood: "failed" })).toContain("gc-tear");
    expect(draw({ mood: "sleeping" })).toContain("gc-z");
    expect(draw({ mood: "resting" })).not.toMatch(/class="gc-(idea|lens|key|sweat|question|check|confetti|glint|tear|z)\b/);
  });

  it("follows the person's pointer only in the moods that attend to them", () => {
    const at = { x: 1, y: 1 };
    expect(draw({ mood: "resting", look: at })).not.toBe(draw({ mood: "resting" }));
    expect(draw({ mood: "asking", look: at })).not.toBe(draw({ mood: "asking" }));
    expect(draw({ mood: "working", look: at })).toBe(draw({ mood: "working" }));
    expect(draw({ mood: "sleeping", look: at })).toBe(draw({ mood: "sleeping" }));
  });

  it("moves more and faster the livelier it is, and less the more senior", () => {
    const amp = (svg: string) => Number(/--gc-amp:([\d.]+)/.exec(svg)![1]);
    const lively = draw({ temperament: { ...EVEN_TEMPERAMENT, energy: 0.95 } }), senior = draw({ temperament: { ...EVEN_TEMPERAMENT, poise: 0.95 } });
    expect(amp(lively)).toBeGreaterThan(amp(draw()));
    expect(amp(senior)).toBeLessThan(amp(draw()));
  });
});

describe("a role, in a person's own words", () => {
  it("is read for a temperament", () => {
    expect(temperamentWords(roleLook("Marketing lead").temperament)).toEqual(expect.arrayContaining(["lively", "senior"]));
    expect(temperamentWords(roleLook("Legal counsel").temperament)).toEqual(expect.arrayContaining(["composed", "reserved", "senior", "precise"]));
    expect(temperamentWords(roleLook("Junior social media intern").temperament)).toEqual(expect.arrayContaining(["lively", "eager"]));
    expect(roleLook("").temperament).toEqual(EVEN_TEMPERAMENT);
    expect(roleLook("Zorblax wrangler").temperament).toEqual(EVEN_TEMPERAMENT);
  });

  it("decides what the character wears, and roles combine", () => {
    expect(roleLook("Chief of Staff").outfit).toMatchObject({ chest: "tie" });
    expect(roleLook("Head of finance").outfit).toMatchObject({ chest: "tie", glasses: true });
    expect(roleLook("Customer support").outfit).toMatchObject({ head: "headset" });
    expect(roleLook("Brand designer").outfit).toMatchObject({ head: "beret" });
    expect(roleLook("Marketing lead").outfit).toMatchObject({ head: "antenna" });
    expect(roleLook("Security auditor").outfit).toMatchObject({ chest: "badge", glasses: true });
    expect(roleLook("Zorblax wrangler").outfit).toEqual({ accent: "#F5A43C" });
    expect(draw({ outfit: roleLook("Head of finance").outfit })).toContain("gc-glasses");
  });

  it("changes the pebble's build a little: rounder when lively, taller when senior", () => {
    expect(bodyPath({ ...EVEN_TEMPERAMENT, energy: 0.9 })).not.toBe(bodyPath(EVEN_TEMPERAMENT));
    expect(bodyPath({ ...EVEN_TEMPERAMENT, poise: 0.9 })).not.toBe(bodyPath(EVEN_TEMPERAMENT));
    for (const t of [EVEN_TEMPERAMENT, roleLook("Marketing lead").temperament, roleLook("Legal counsel").temperament]) expect(bodyPath(t).replace(/[-\d.\s]/g, "")).toMatch(/^MC+Z$/);
  });

  it("decides how a win is taken: the composed with quiet pride, the lively with a leap even for a small one", () => {
    expect(carriedMood("celebrating", roleLook("Chief of Staff").temperament)).toBe("proud");
    expect(carriedMood("done", roleLook("Junior social media marketing intern").temperament)).toBe("celebrating");
    expect(carriedMood("celebrating", EVEN_TEMPERAMENT)).toBe("celebrating");
    expect(carriedMood("working", roleLook("Chief of Staff").temperament)).toBe("working");
  });
});
