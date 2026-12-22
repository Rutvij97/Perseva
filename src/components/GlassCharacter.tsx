// Copyright (c) 2026 the Perseva authors.
// Perseva's assistant, drawn and moved entirely in code: a pebble of frosted glass with a warm light inside it. The
// light is part of how it feels (it breathes at rest, brightens when pleased, runs hot under strain, cools in sleep).
// A role, in whatever words a person gives it, changes the character a little: what it wears, the finish of its glass,
// its proportions and eyes, and how much it moves.
import { useId, type CSSProperties, type ReactNode } from "react";

import "./glass-character.css";

export const GLASS_MOODS = [
  "resting", "listening", "thinking", "searching", "working", "straining", "asking", "done", "celebrating", "proud", "failed", "sleeping",
] as const;
export type GlassMood = (typeof GLASS_MOODS)[number];

/** How a character carries itself, each from 0 to 1. Energy: composed to lively. Warmth: reserved to warm. Poise:
 * eager to senior. Focus: loose to precise. */
export interface Temperament { energy: number; warmth: number; poise: number; focus: number }
export const EVEN_TEMPERAMENT: Temperament = { energy: 0.5, warmth: 0.5, poise: 0.5, focus: 0.5 };

export type HeadWear = "antenna" | "beret" | "headset" | "cap" | "mortarboard" | "chefhat";
export type ChestWear = "tie" | "badge" | "heart";
/** What the character wears for its role: pieces of glass and brushed metal, made the way it is made. */
export interface Outfit { head?: HeadWear; glasses?: boolean; chest?: ChestWear; accent: string }
export const PLAIN_OUTFIT: Outfit = { accent: "#F5A43C" };

/** Everything a role changes about the character. */
export interface RoleLook { temperament: Temperament; outfit: Outfit }

type Eyes = "open" | "wide" | "lidded" | "down" | "happy" | "content" | "asleep" | "strain" | "sad";
type Mouth = "soft" | "smile" | "grin" | "laugh" | "flat" | "hmm" | "oh" | "frown" | "grit" | "smug" | "tongue" | "tiny";
type Extra = "glance" | "waves" | "dots" | "idea" | "lens" | "scan" | "keys" | "sweat" | "steam" | "question" | "check" | "sheen" | "confetti" | "glint" | "tear" | "zzz";

interface Look {
  eyes: Eyes;
  gaze: [number, number];
  mouth: Mouth;
  tilt: number;
  brows?: "raised" | "one" | "knit" | "sad";
  blush?: number;
  /** The light inside in this mood: a colour of the mood's own, or null to keep the character's, and how strong. */
  heart: [string | null, number];
  /** Whether the eyes follow the person's pointer in this mood. */
  attends?: boolean;
  extras: Extra[];
}

const AMBER = "#F5A43C", GOLD = "#FFC552", CORAL = "#F0603F", INDIGO = "#6F7FDC", SLATE = "#8D96A8", INK = "#1E2430";

const LOOKS: Record<GlassMood, Look> = {
  resting: { eyes: "open", gaze: [0, 0], mouth: "soft", tilt: 0, heart: [null, 0.8], attends: true, extras: ["glance"] },
  listening: { eyes: "wide", gaze: [4, 2], mouth: "oh", tilt: 6, brows: "raised", heart: [null, 0.9], attends: true, extras: ["waves"] },
  thinking: { eyes: "open", gaze: [-7, -8], mouth: "hmm", tilt: -5, brows: "one", heart: [null, 0.75], extras: ["dots", "idea"] },
  searching: { eyes: "wide", gaze: [0, -1], mouth: "tiny", tilt: 0, heart: [null, 0.85], extras: ["lens", "scan"] },
  working: { eyes: "down", gaze: [0, 6], mouth: "tongue", tilt: 0, heart: [null, 1], extras: ["keys"] },
  straining: { eyes: "strain", gaze: [0, 1], mouth: "grit", tilt: 0, brows: "knit", blush: 0.55, heart: [CORAL, 1], extras: ["sweat", "steam"] },
  asking: { eyes: "wide", gaze: [1, -1], mouth: "oh", tilt: -10, brows: "one", blush: 0.18, heart: [null, 0.9], attends: true, extras: ["question"] },
  done: { eyes: "happy", gaze: [0, 0], mouth: "smile", tilt: 0, blush: 0.36, heart: [GOLD, 1], extras: ["check", "sheen"] },
  celebrating: { eyes: "happy", gaze: [0, -2], mouth: "laugh", tilt: 0, blush: 0.42, heart: [GOLD, 1], extras: ["confetti", "sheen"] },
  proud: { eyes: "content", gaze: [0, -3], mouth: "smug", tilt: -5, blush: 0.2, heart: [GOLD, 0.95], extras: ["glint", "sheen"] },
  failed: { eyes: "sad", gaze: [0, 7], mouth: "frown", tilt: 4, brows: "sad", heart: [SLATE, 0.4], extras: ["tear"] },
  sleeping: { eyes: "asleep", gaze: [0, 4], mouth: "oh", tilt: 8, heart: [INDIGO, 0.5], extras: ["zzz"] },
};

/** A senior, composed character takes a win with quiet pride; a lively one cannot keep still even for a small one. */
export function carriedMood(mood: GlassMood, temperament: Temperament): GlassMood {
  if (mood === "celebrating" && temperament.poise > 0.72 && temperament.energy < 0.6) return "proud";
  if (mood === "done" && temperament.energy > 0.78 && temperament.poise < 0.6) return "celebrating";
  return mood;
}

/** The pebble's outline. Lively characters are rounder, composed ones squarer, senior ones a little taller. */
export function bodyPath(t: Temperament): string {
  const n = (value: number) => +value.toFixed(1);
  const tall = (t.poise - 0.5) * 12, round = (t.energy - 0.5) * 2;
  const top = 10 - tall, bottom = 190 + tall * 0.4, left = 10 + Math.max(0, tall) * 0.5, right = 192 - Math.max(0, tall) * 0.3;
  const mid = (top + bottom) / 2, half = (bottom - top) / 2;
  const corner = 34 + round * 12 + (t.warmth - 0.5) * 12, depth = 88 + round * 12, k = 0.5523 - round * 0.06;
  const from = right - depth;
  return `M${n(left + corner)} ${n(top)}C${n(left + corner + (from - left - corner) / 3)} ${n(top)} ${n(from - (from - left - corner) / 3)} ${n(top)} ${n(from)} ${n(top)}`
    + `C${n(from + depth * k)} ${n(top)} ${n(right)} ${n(mid - half * k)} ${n(right)} ${n(mid)}`
    + `C${n(right)} ${n(mid + half * k)} ${n(from + depth * k)} ${n(bottom)} ${n(from)} ${n(bottom)}`
    + `C${n(from - (from - left - corner) / 3)} ${n(bottom)} ${n(left + corner + (from - left - corner) / 3)} ${n(bottom)} ${n(left + corner)} ${n(bottom)}`
    + `C${n(left + corner * 0.45)} ${n(bottom)} ${n(left)} ${n(bottom - corner * 0.45)} ${n(left)} ${n(bottom - corner)}`
    + `C${n(left)} ${n(bottom - corner - (bottom - top - 2 * corner) / 3)} ${n(left)} ${n(top + corner + (bottom - top - 2 * corner) / 3)} ${n(left)} ${n(top + corner)}`
    + `C${n(left)} ${n(top + corner * 0.45)} ${n(left + corner * 0.45)} ${n(top)} ${n(left + corner)} ${n(top)}Z`;
}

const stroke = (width: number) => ({ fill: "none", stroke: INK, strokeWidth: width, strokeLinecap: "round" as const, strokeLinejoin: "round" as const });

function eye(kind: Eyes, side: -1 | 1, lidColour: string, restLid: number, round: number) {
  if (kind === "happy") return <path d="M-9 4Q0 -9 9 4" {...stroke(5.4)} />;
  if (kind === "content") return <path d="M-9 -1Q0 7 9 -1" {...stroke(5.4)} />;
  if (kind === "asleep") return <path d="M-8 0Q0 5 8 0" {...stroke(4.6)} />;
  if (kind === "strain") return <path d={side < 0 ? "M-7 -8L7 0L-7 8" : "M7 -8L-7 0L7 8"} {...stroke(5.4)} />;
  const w = (kind === "wide" ? 15 : 12.5) + round, h = kind === "wide" ? 27 : kind === "sad" ? 21 : 23;
  const lid = kind === "lidded" ? 0.38 : kind === "down" ? 0.46 : kind === "sad" ? 0.34 : kind === "wide" ? 0 : restLid;
  return (
    <g>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={w / 2} fill={INK} />
      <circle className="gc-catch" cx={w * 0.16} cy={-h * 0.22} r={kind === "wide" || kind === "sad" ? 3.4 : 2.7} fill="#FFFFFF" />
      {kind === "sad" && <circle cx={-w * 0.18} cy={h * 0.18} r={1.7} fill="#FFFFFF" opacity={0.85} />}
      {lid > 0 && <rect x={-w} y={-h / 2 - 6} width={w * 2} height={h * lid + 6} fill={lidColour} transform={`rotate(${kind === "sad" ? side * 17 : 0})`} />}
    </g>
  );
}

function brow(kind: NonNullable<Look["brows"]>, side: -1 | 1) {
  const d = kind === "raised" ? "M-8 0Q0 -5 8 0"
    : kind === "knit" ? (side < 0 ? "M-8 -4L8 4" : "M-8 4L8 -4")
    : kind === "sad" ? (side < 0 ? "M-8 4L8 -3" : "M-8 -3L8 4")
    : side < 0 ? "M-8 1Q0 0 8 1" : "M-8 -4Q0 -9 8 -5";
  return <path d={d} {...stroke(3.8)} opacity={0.85} />;
}

function mouth(kind: Mouth): ReactNode {
  switch (kind) {
    case "smile": return <path d="M-12 -1Q0 12 12 -1" {...stroke(5)} />;
    case "grin": return <path d="M-13 -3Q0 16 13 -3Z" fill={INK} stroke={INK} strokeWidth={2} strokeLinejoin="round" />;
    case "laugh": return <g><path d="M-14 -4Q0 20 14 -4Z" fill={INK} stroke={INK} strokeWidth={2} strokeLinejoin="round" /><path d="M-7 8Q0 3 7 8Q0 14 -7 8Z" fill="#F0867A" /></g>;
    case "flat": return <path d="M-7 1L7 1" {...stroke(5)} />;
    case "hmm": return <path d="M-3 1Q5 -3 11 2" {...stroke(5)} />;
    case "oh": return <ellipse className="gc-oh" cx={0} cy={0} rx={4.8} ry={5.6} fill={INK} />;
    case "frown": return <path className="gc-wobble" d="M-9 4Q-4 -3 0 -1Q4 -3 9 4" {...stroke(5)} />;
    case "grit": return <g><rect x={-13} y={-6} width={26} height={12} rx={5} fill="#FFFFFF" stroke={INK} strokeWidth={3.4} /><path d="M-4.4 -6V6M4.4 -6V6M-13 0H13" stroke={INK} strokeWidth={2.2} /></g>;
    case "smug": return <path d="M-9 0Q3 8 12 -4" {...stroke(5)} />;
    case "tongue": return <g><path d="M-7 0Q0 4 8 0" {...stroke(5)} /><path className="gc-tongue" d="M4 1Q6 9 11 6Q12 2 9 0Z" fill="#F0867A" stroke={INK} strokeWidth={1.6} strokeLinejoin="round" /></g>;
    case "tiny": return <path d="M-5 0Q0 4 5 0" {...stroke(4.6)} />;
    default: return <path d="M-9 0Q0 7 9 0" {...stroke(5)} />;
  }
}

/** One piece of tinted glass: its body, the light caught along its upper edge, and a soft bright spot. */
function glassPiece(d: string, fill: string, shine: string, key?: string | number): ReactNode {
  return (
    <g key={key}>
      <path d={d} fill={fill} />
      <path d={d} fill="url(#gc-gloss)" />
      <path d={d} fill="none" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1.3" />
      <path d={shine} fill="none" stroke="#FFFFFF" strokeWidth="3.6" strokeLinecap="round" opacity="0.7" filter="url(#gc-shine)" />
    </g>
  );
}

function headWear(kind: HeadWear, id: string): ReactNode {
  const tint = `url(#${id}-acc)`, metal = "url(#gc-metal)", dark = "url(#gc-dark)", white = "url(#gc-white)", drop = "url(#gc-drop)";
  switch (kind) {
    case "antenna": return (
      <g transform="translate(74 13)"><g className="gc-wear-sway gc-wear-root" filter={drop}>
        <ellipse cx="0" cy="1" rx="11" ry="5" fill={metal} />
        <path d="M0 0C-6 -14 -4 -26 4 -38" fill="none" stroke={metal} strokeWidth="4.2" strokeLinecap="round" />
        <path d="M-1.4 -4C-5.4 -15 -3.6 -25 2.6 -35" fill="none" stroke="#FFFFFF" strokeWidth="1.1" strokeLinecap="round" opacity="0.8" />
        <circle className="gc-wear-halo" cx="5" cy="-47" r="21" fill={`url(#${id}-bead)`} opacity="0.55" filter={`url(#${id}-soft)`} />
        <circle cx="5" cy="-47" r="12.5" fill={`url(#${id}-bead)`} />
        <circle cx="5" cy="-47" r="12.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="1.2" />
        <ellipse cx="0.6" cy="-52" rx="4.6" ry="3" fill="#FFFFFF" opacity="0.92" transform="rotate(-28 0.6 -52)" />
        <circle cx="10" cy="-41" r="1.7" fill="#FFFFFF" opacity="0.55" />
        <g className="gc-wear-ping" fill="none" strokeLinecap="round"><path d="M24 -60Q33 -47 24 -34" stroke={tint} strokeWidth="3" /><path d="M34 -67Q48 -47 34 -27" stroke={tint} strokeWidth="2.4" opacity="0.6" /></g>
      </g></g>
    );
    case "beret": return (
      <g transform="translate(70 16) rotate(-10)" filter={drop}>
        {glassPiece("M-52 4C-60 -20 -24 -34 8 -32C42 -30 64 -14 54 6C34 16 -34 16 -52 4Z", tint, "M-38 -10C-22 -24 12 -27 32 -18")}
        <path d="M-51 4C-34 15 34 15 54 6C52 12 34 21 2 21C-30 21 -48 13 -51 4Z" fill="#101522" opacity="0.28" />
        <path d="M8 -32Q9 -43 17 -45" fill="none" stroke={metal} strokeWidth="3.6" strokeLinecap="round" />
        <circle cx="18" cy="-45" r="3" fill={metal} />
      </g>
    );
    case "headset": return (
      <g filter={drop}>
        <path d="M14 98C8 28 62 -6 114 3" fill="none" stroke={dark} strokeWidth="8" strokeLinecap="round" />
        <path d="M17 80C18 36 62 6 108 5" fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
        <rect x="-3" y="78" width="27" height="44" rx="13.5" fill={metal} />
        {glassPiece("M0 96C0 87 5 81 11 81C17 81 21 87 21 96V104C21 113 17 119 11 119C5 119 0 113 0 104Z", tint, "M5 90C6 86 8 84.6 11 84.6")}
        <path d="M11 120C12 142 22 150 50 147" fill="none" stroke={metal} strokeWidth="3.4" strokeLinecap="round" />
        <circle className="gc-wear-halo" cx="56" cy="146" r="13" fill={`url(#${id}-bead)`} opacity="0.5" filter={`url(#${id}-soft)`} />
        <rect x="47" y="140" width="19" height="12" rx="6" fill={`url(#${id}-bead)`} /><rect x="47" y="140" width="19" height="12" rx="6" fill="none" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="1.1" />
        <path d="M51 143.4H58" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" opacity="0.85" />
      </g>
    );
    case "cap": return (
      <g transform="translate(86 18)" filter={drop}>
        {glassPiece("M46 6Q84 0 104 16Q78 21 50 15Z", tint, "M56 7Q78 5 92 12")}
        <path d="M46 6Q84 0 104 16Q78 21 50 15Z" fill="#101522" opacity="0.3" />
        {glassPiece("M-64 6C-60 -38 36 -44 54 6Z", tint, "M-46 -10C-30 -30 12 -34 34 -18")}
        <path d="M-6 -34C-12 -20 -14 -8 -14 6M-6 -34C6 -22 12 -8 14 6" fill="none" stroke="#101522" strokeOpacity="0.16" strokeWidth="1.6" />
        <circle cx="-6" cy="-34" r="4.2" fill={metal} /><circle cx="-7.2" cy="-35.2" r="1.3" fill="#FFFFFF" opacity="0.8" />
      </g>
    );
    case "mortarboard": return (
      <g transform="translate(92 8)" filter={drop}>
        <path d="M-32 2V17Q0 31 32 17V2Z" fill={dark} /><path d="M-32 6Q0 18 32 6" fill="none" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="1.4" />
        <path d="M-62 -9L0 -33L62 -9L0 15Z" fill={dark} />
        <path d="M-62 -9L0 -33L62 -9L0 -3Z" fill="#FFFFFF" opacity="0.14" />
        <path d="M-62 -9L0 -33L62 -9" fill="none" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="1.3" strokeLinejoin="round" />
        <circle cx="0" cy="-9" r="4.4" fill={metal} /><circle cx="-1.2" cy="-10.2" r="1.3" fill="#FFFFFF" opacity="0.85" />
        <g className="gc-wear-sway"><path d="M0 -9Q40 -6 48 20" fill="none" stroke={metal} strokeWidth="3" strokeLinecap="round" /><path d="M43 19H53L55 38H41Z" fill={metal} /><path d="M44.6 23V36M48 23V37M51.4 23V36" stroke="#7A5A22" strokeOpacity="0.5" strokeWidth="1" /></g>
      </g>
    );
    default: return (
      <g transform="translate(88 14)" filter={drop}>
        <path d="M-42 8V-14C-70 -18 -62 -56 -32 -48C-26 -72 26 -72 32 -48C62 -56 70 -18 42 -14V8Z" fill={white} />
        <path d="M-42 8V-14C-70 -18 -62 -56 -32 -48C-26 -72 26 -72 32 -48C62 -56 70 -18 42 -14V8Z" fill="none" stroke="#FFFFFF" strokeWidth="1.4" />
        <path d="M-30 -46C-22 -62 18 -64 26 -50" fill="none" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" opacity="0.95" filter="url(#gc-shine)" />
        <path d="M-16 -14C-18 -26 -16 -36 -12 -42M14 -14C16 -26 14 -36 10 -42" fill="none" stroke="#8C95A6" strokeOpacity="0.35" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M-42 -6H42V8H-42Z" fill="#8C95A6" opacity="0.16" />
      </g>
    );
  }
}

function chestWear(kind: ChestWear, id: string): ReactNode {
  const tint = `url(#${id}-acc)`, metal = "url(#gc-metal)", white = "url(#gc-white)", drop = "url(#gc-drop)";
  if (kind === "tie") return (
    <g transform="translate(96 147)" filter={drop}>
      {glassPiece("M-27 -11L-4 3L-19 15Z", white, "M-23 -7L-10 1")}
      {glassPiece("M27 -11L4 3L19 15Z", white, "M23 -7L10 1")}
      {glassPiece("M-6 0H6L4 10H-4Z", tint, "M-3.4 2.4H1")}
      {glassPiece("M-4 10H4L9.5 35L0 45L-9.5 35Z", tint, "M-2.4 13L-6 33")}
      <path d="M-8 26L8.4 20.6L9 23.6L-7.4 29Z" fill={metal} />
    </g>
  );
  if (kind === "badge") return (
    <g transform="translate(48 148)" filter={drop}>
      <path d="M0 -20L18 -13V3C18 14 8 21 0 25C-8 21 -18 14 -18 3V-13Z" fill={metal} />
      {glassPiece("M0 -15.4L13.8 -10V3C13.8 11 6.6 16.4 0 19.6C-6.6 16.4 -13.8 11 -13.8 3V-10Z", tint, "M-9 -7L0 -11")}
      <path d="M-6.4 2L-1.6 7L7.4 -3.4" fill="none" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
  return (
    <g transform="translate(48 150)" filter={drop}>
      <path className="gc-wear-halo" d="M0 17C-22 3 -17 -17 0 -6C17 -17 22 3 0 17Z" fill={`url(#${id}-bead)`} opacity="0.5" filter={`url(#${id}-soft)`} transform="scale(1.35)" />
      {glassPiece("M0 17C-22 3 -17 -17 0 -6C17 -17 22 3 0 17Z", tint, "M-11 -5Q-8 -10 -3 -7")}
    </g>
  );
}

function glassesWear(): ReactNode {
  return (
    <g className="gc-glasses" filter="url(#gc-drop)">
      {[53, 101].map((x) => (
        <g key={x}>
          <rect x={x} y={67} width={40} height={42} rx={17} fill="url(#gc-lens)" />
          <rect x={x} y={67} width={40} height={42} rx={17} fill="none" stroke="url(#gc-metal)" strokeWidth="3.4" />
          <rect x={x + 1.8} y={68.8} width={36.4} height={38.4} rx={15.4} fill="none" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="0.9" />
          <path d={`M${x + 8} ${80}L${x + 17} ${71.6}M${x + 13} ${84}L${x + 25} ${72.6}`} stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" opacity="0.7" />
        </g>
      ))}
      <path d="M93 84Q97 79.4 101 84" fill="none" stroke="url(#gc-metal)" strokeWidth="3.4" strokeLinecap="round" />
    </g>
  );
}

/** The materials everything worn is made of, shared by every character on the page. */
function Materials({ id, accent }: { id: string; accent: string }) {
  return (
    <>
      <linearGradient id={`${id}-acc`} x1="0.2" y1="0" x2="0.8" y2="1">
        <stop offset="0" style={{ stopColor: `color-mix(in srgb, ${accent} 48%, #ffffff)` }} /><stop offset="0.45" style={{ stopColor: accent }} /><stop offset="1" style={{ stopColor: `color-mix(in srgb, ${accent} 66%, #0d1220)` }} />
      </linearGradient>
      <radialGradient id={`${id}-bead`} cx="0.36" cy="0.3" r="0.8">
        <stop offset="0" style={{ stopColor: `color-mix(in srgb, ${accent} 30%, #ffffff)` }} /><stop offset="0.5" style={{ stopColor: accent }} /><stop offset="1" style={{ stopColor: `color-mix(in srgb, ${accent} 62%, #0d1220)` }} />
      </radialGradient>
      <linearGradient id="gc-gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFFFFF" stopOpacity="0.5" /><stop offset="0.42" stopColor="#FFFFFF" stopOpacity="0.06" /><stop offset="1" stopColor="#0D1220" stopOpacity="0.16" /></linearGradient>
      <linearGradient id="gc-metal" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFF4D6" /><stop offset="0.28" stopColor="#E3C27E" /><stop offset="0.52" stopColor="#A7823F" /><stop offset="0.72" stopColor="#F1DCA6" /><stop offset="1" stopColor="#B38D48" />
      </linearGradient>
      <linearGradient id="gc-dark" x1="0.1" y1="0" x2="0.9" y2="1"><stop offset="0" stopColor="#7C8498" /><stop offset="0.5" stopColor="#343947" /><stop offset="1" stopColor="#15181F" /></linearGradient>
      <linearGradient id="gc-white" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stopColor="#FFFFFF" /><stop offset="0.6" stopColor="#EEF1F6" /><stop offset="1" stopColor="#C6CCD8" /></linearGradient>
      <linearGradient id="gc-lens" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FFFFFF" stopOpacity="0.42" /><stop offset="0.5" stopColor="#CFE3FF" stopOpacity="0.14" /><stop offset="1" stopColor="#FFFFFF" stopOpacity="0.26" /></linearGradient>
      <filter id="gc-drop" x="-40%" y="-40%" width="180%" height="190%"><feDropShadow dx="0" dy="3.5" stdDeviation="3.2" floodColor="#0E1220" floodOpacity="0.3" /></filter>
      <filter id="gc-shine" x="-40%" y="-80%" width="180%" height="260%"><feGaussianBlur stdDeviation="0.9" /></filter>
    </>
  );
}

export interface GlassCharacterProps {
  mood?: GlassMood;
  size?: number;
  temperament?: Temperament;
  outfit?: Outfit;
  /** A colour of the assistant's own; the glass is pearl without one. */
  tint?: string;
  /** Where the person's pointer is, from -1 to 1 each way; the eyes follow it in the moods that attend to the person. */
  look?: { x: number; y: number };
  /** "body" frames the pebble alone, as an avatar is framed; what it wears and throws up may spill past the frame. */
  fit?: "scene" | "body";
  /** Held still: a row of many assistants should not all be moving. */
  still?: boolean;
  /** Without what a mood puts around it (a question mark, sparks): for an avatar too small to carry them. */
  bare?: boolean;
  label?: string;
}

export function GlassCharacter({ mood = "resting", size = 96, temperament = EVEN_TEMPERAMENT, outfit = PLAIN_OUTFIT, tint, look: pointer, fit = "scene", still = false, bare = false, label }: GlassCharacterProps) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const shown = carriedMood(mood, temperament);
  const look = LOOKS[shown];
  const body = bodyPath(temperament);
  const amp = 0.5 + temperament.energy * 1.05 - (temperament.poise - 0.5) * 0.36;
  const tempo = 0.72 + temperament.energy * 0.6 - (temperament.poise - 0.5) * 0.2;
  const resting = shown === "resting";
  const mouthKind: Mouth = resting ? (temperament.warmth > 0.66 ? "smile" : temperament.warmth < 0.3 ? "flat" : "soft")
    : shown === "working" && temperament.focus > 0.7 ? "flat" : look.mouth;
  const eyeKind: Eyes = resting && temperament.poise > 0.7 ? "lidded" : resting && temperament.energy > 0.75 ? "wide" : look.eyes;
  const restLid = temperament.focus > 0.7 ? 0.2 : 0;
  const eyeRound = (temperament.warmth - 0.5) * 3.4;
  const blush = Math.max(look.blush ?? 0, resting || shown === "listening" ? Math.max(0, temperament.warmth - 0.55) * 0.7 : 0);
  const [moodColour, heartStrength] = look.heart;
  const heartColour = moodColour ?? AMBER;
  const glass = tint
    ? [`color-mix(in srgb, ${tint} 36%, #ffffff)`, `color-mix(in srgb, ${tint} 70%, #e9ecf1)`, `color-mix(in srgb, ${tint} 78%, #5d6472)`]
    : ["#F7F8FA", "#D8DBE1", "#ADB2BD"];
  const crystal = temperament.poise > 0.62, faceted = temperament.focus > 0.66, frosted = temperament.warmth > 0.62;
  const gaze = [look.gaze[0] + (look.attends && pointer ? pointer.x * 6 : 0), look.gaze[1] + (look.attends && pointer ? pointer.y * 4.5 : 0)];
  const style = { "--gc-amp": amp.toFixed(3), "--gc-tempo": tempo.toFixed(3), "--gc-heart": String(heartStrength) } as CSSProperties;
  const has = (extra: Extra) => !bare && look.extras.includes(extra);

  return (
    <svg viewBox={fit === "body" ? "32 43 174 174" : "0 0 240 240"} width={`${size}px`} height={`${size}px`} role="img" aria-label={label ?? shown} className={`gc gc-${shown}${still ? " gc-still" : ""}`} style={style}>
      <defs>
        <linearGradient id={`${id}-glass`} x1="0.12" y1="0" x2="0.88" y2="1">
          <stop offset="0" style={{ stopColor: glass[0] }} /><stop offset="0.55" style={{ stopColor: glass[1] }} /><stop offset="1" style={{ stopColor: glass[2] }} />
        </linearGradient>
        <radialGradient id={`${id}-heart`}>
          <stop offset="0" style={{ stopColor: heartColour, stopOpacity: 0.95 }} /><stop offset="0.55" style={{ stopColor: heartColour, stopOpacity: 0.45 }} /><stop offset="1" style={{ stopColor: heartColour, stopOpacity: 0 }} />
        </radialGradient>
        <Materials id={id} accent={outfit.accent} />
        <linearGradient id={`${id}-rim`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" /><stop offset="0.45" stopColor="#FFFFFF" stopOpacity="0.15" /><stop offset="1" stopColor="#3A4050" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0" /><stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.75" /><stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${id}-depth`} cx="0.32" cy="0.24" r="0.95">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.55" /><stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0" /><stop offset="1" stopColor="#20242E" stopOpacity="0.22" />
        </radialGradient>
        <clipPath id={`${id}-clip`}><path d={body} /></clipPath>
        <filter id={`${id}-soft`} x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="9" /></filter>
        <filter id={`${id}-blush`} x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="3.2" /></filter>
      </defs>
      {fit === "scene" && <ellipse className="gc-ground" cx="120" cy="222" rx="62" ry="7" fill="#000000" opacity="0.2" />}
      <g transform="translate(29 40) scale(0.9)">
        <g className="gc-stage">
          <g className="gc-pose" style={{ transform: `rotate(${look.tilt}deg)` }}>
            <g className="gc-body">
              <path d={body} fill={`url(#${id}-glass)`} />
              <g clipPath={`url(#${id}-clip)`}>
                <g className="gc-heart"><ellipse cx="58" cy="152" rx="80" ry="72" fill={`url(#${id}-heart)`} filter={`url(#${id}-soft)`} /></g>
                <path d={body} fill={`url(#${id}-depth)`} />
                {frosted && <ellipse cx="70" cy="56" rx="96" ry="60" fill="#FFFFFF" opacity="0.2" filter={`url(#${id}-soft)`} />}
                {faceted && <path d="M-10 74L132 -14H168L-10 128Z" fill="#FFFFFF" opacity="0.13" />}
                {has("scan") && <rect className="gc-scan" x="-60" y="0" width="46" height="200" fill={`url(#${id}-sheen)`} />}
                {has("sheen") && <rect className="gc-sheen" x="-70" y="-20" width="52" height="260" fill={`url(#${id}-sheen)`} />}
              </g>
              <path d={body} fill="none" stroke={`url(#${id}-rim)`} strokeWidth={crystal ? 3.8 : 3.2} />
              {crystal && <path d={body} fill="none" stroke="#FFFFFF" strokeOpacity="0.42" strokeWidth="1.5" transform="translate(101 100) scale(0.925) translate(-101 -100)" />}
              {outfit.chest && chestWear(outfit.chest, id)}
              <g className="gc-face" style={{ transform: `translate(${gaze[0].toFixed(2)}px, ${gaze[1].toFixed(2)}px)` }}>
                <g className="gc-face-move">
                  {blush > 0 && ([-1, 1] as const).map((side) => <ellipse key={side} cx={96 + side * 35} cy={110} rx={11} ry={7} fill="#FF6F61" opacity={blush} filter={`url(#${id}-blush)`} />)}
                  <g className="gc-eyes">
                    {([-1, 1] as const).map((side) => (
                      <g key={side} transform={`translate(${96 + side * 23} 88)`}>
                        <g className={`gc-eye gc-eye-${side < 0 ? "l" : "r"}`}>{eye(eyeKind, side, glass[1], restLid, eyeRound)}</g>
                      </g>
                    ))}
                  </g>
                  {look.brows && ([-1, 1] as const).map((side) => <g key={side} transform={`translate(${96 + side * 23} ${eyeKind === "wide" ? 64 : 67})`}><g className={`gc-brow gc-brow-${side < 0 ? "l" : "r"}`}>{brow(look.brows!, side)}</g></g>)}
                  <g transform="translate(96 119)"><g className="gc-mouth">{mouth(mouthKind)}</g></g>
                  {outfit.glasses && glassesWear()}
                  {has("lens") && (
                    <g className="gc-lens"><circle cx="0" cy="0" r="21" fill="#FFFFFF" fillOpacity="0.22" stroke={INK} strokeWidth="4.2" /><path d="M15 15L30 31" {...stroke(6.5)} /><path d="M-11 -8Q-5 -15 4 -15" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.8" /></g>
                  )}
                  {has("tear") && <path className="gc-tear" d="M0 -8C4 -2 5.5 0 5.5 3.2A5.5 5.5 0 0 1 -5.5 3.2C-5.5 0 -4 -2 0 -8Z" fill="#9FD4F5" stroke="#FFFFFF" strokeOpacity="0.9" strokeWidth="1.2" />}
                </g>
              </g>
              {outfit.head && headWear(outfit.head, id)}
              {has("sweat") && [0, 1].map((n) => <path key={n} className={`gc-sweat gc-sweat-${n}`} d="M0 -9C4 -3 6 0 6 3.5A6 6 0 0 1 -6 3.5C-6 0 -4 -3 0 -9Z" fill="#BFE3F7" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="1.2" />)}
            </g>
          </g>
          {has("waves") && <g fill="none" stroke={AMBER} strokeWidth="4" strokeLinecap="round">{[0, 1, 2].map((n) => <path key={n} className={`gc-wave gc-wave-${n}`} d={`M${226 - n * 12} ${74 + n * 8}Q${214 - n * 12} 102 ${226 - n * 12} ${130 - n * 8}`} />)}</g>}
          {has("dots") && <g fill={INK} opacity="0.78">{[0, 1, 2].map((n) => <circle key={n} className={`gc-dot gc-dot-${n}`} cx={150 + n * 15} cy={30 - n * 10} r={4 + n * 1.5} />)}</g>}
          {has("idea") && (
            <g transform="translate(196 -6)"><g className="gc-idea">
              <path d="M0 -15V-23M12 -9L18 -15M-12 -9L-18 -15M17 4H25M-17 4H-25" stroke={GOLD} strokeWidth="3.2" strokeLinecap="round" />
              <path d="M0 -10A10 10 0 0 1 6 8V12H-6V8A10 10 0 0 1 0 -10Z" fill={GOLD} stroke={INK} strokeWidth="2.4" strokeLinejoin="round" /><path d="M-4 16H4" {...stroke(2.6)} />
            </g></g>
          )}
          {has("keys") && <g fill={INK} opacity="0.7">{[0, 1, 2, 3, 4].map((n) => <rect key={n} className={`gc-key gc-key-${n}`} x={38 + n * 26} y={196} width={18} height={7} rx={3.5} />)}</g>}
          {has("steam") && <g fill="#FFFFFF" opacity="0.85">{[0, 1].map((n) => <g key={n} transform={`translate(${54 + n * 78} ${-2 - n * 4})`}><g className={`gc-steam gc-steam-${n}`}><circle cx="0" cy="0" r="8" /><circle cx="9" cy="-4" r="6" /><circle cx="-8" cy="-3" r="5" /></g></g>)}</g>}
          {has("question") && <g transform="translate(182 20)"><g className="gc-question"><path d="M-9 -9C-9 -21 9 -21 9 -9C9 -1 0 -1 0 8" fill="none" stroke={AMBER} strokeWidth="7" strokeLinecap="round" /><circle cx="0" cy="20" r="4.2" fill={AMBER} /></g></g>}
          {has("glint") && <g transform="translate(186 22)"><path className="gc-glint" d="M0 -15Q1.8 -1.8 15 0Q1.8 1.8 0 15Q-1.8 1.8 -15 0Q-1.8 -1.8 0 -15Z" fill={GOLD} /></g>}
          {has("check") && <g transform="translate(184 22)"><g className="gc-check"><circle cx="0" cy="0" r="19" fill={GOLD} stroke={INK} strokeWidth="2.6" /><path d="M-8 1L-2.5 7L9 -6" fill="none" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></g></g>}
          {has("confetti") && <g>{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => (
            <g key={n} transform={`translate(98 92) rotate(${n * 30 + 12})`}>
              <g className={`gc-confetti gc-confetti-${n % 4}`}>
                {n % 3 === 0 ? <rect x="-4" y="-7" width="8" height="14" rx="2.5" fill={[GOLD, CORAL, "#5BC0BE", "#FFFFFF"][n % 4]} />
                  : n % 3 === 1 ? <circle cx="0" cy="0" r="5" fill={[CORAL, "#5BC0BE", GOLD, "#B79CFF"][n % 4]} />
                  : <path d="M0 -7L6 5H-6Z" fill={["#5BC0BE", GOLD, "#B79CFF", CORAL][n % 4]} />}
              </g>
            </g>
          ))}</g>}
          {has("zzz") && <g {...stroke(4.6)} opacity="0.72">{[0, 1, 2].map((n) => (
            <g key={n} transform={`translate(${158 + n * 15} ${42 - n * 16}) scale(${0.7 + n * 0.26})`}><path className={`gc-z gc-z-${n}`} d="M-7 -7H7L-7 7H7" /></g>
          ))}</g>}
        </g>
      </g>
    </svg>
  );
}

const TRAITS: Array<[keyof Temperament, number, RegExp]> = [
  ["energy", 1, /\b(marketing|growth|sales|social|community|brand|launch|event|creative|design|content|recruit|outreach|promot|influenc|pr|publicist|campaign|startup|entertain|host|coach|trainer|game|music|video|hype)\w*/g],
  ["energy", -1, /\b(legal|law|counsel|finance|financ|account|audit|complian|secur|risk|research|analyst|architect|archiv|librar|actuar|tax|governance|strateg|advis|ethic|chief|director|executive)\w*/g],
  ["warmth", 1, /\b(support|success|care|hr|people|coach|teach|tutor|mentor|community|assistant|onboard|nurs|concierge|companion|wellness|therap|host|guide|help|service|welcome|family|kids|friend|health)\w*/g],
  ["warmth", -1, /\b(audit|legal|law|secur|complian|qa|critic|review|risk|inspect|enforc|penetration|forensic|judge|examin|tax)\w*/g],
  ["poise", 1, /\b(chief|head|lead|senior|principal|director|vp|vice|executive|exec|manager|partner|counsel|staff|architect|president|founder|officer|ceo|cfo|cto|coo|cmo|veteran|expert)\w*/g],
  ["poise", -1, /\b(intern|junior|trainee|associate|apprentice|assistant|rookie|newbie|helper|runner)\w*/g],
  ["focus", 1, /\b(engineer|developer|program|code|coding|data|analyst|finance|account|qa|test|ops|operations|devops|sre|secur|audit|legal|research|scientist|editor|proofread|architect|quant|tax)\w*/g],
  ["focus", -1, /\b(brainstorm|creative|social|community|ideas|improv|play|dream|explor|story|art|music|poet|marketing)\w*/g],
];

const HEADS: Array<[HeadWear, string, RegExp]> = [
  ["mortarboard", "#3FA66B", /\b(teach|tutor|professor|lectur|educat|school|study|homework|mentor|coach|trainer)\w*/],
  ["chefhat", "#F5A43C", /\b(chef|cook|recipe|kitchen|food|bak|meal|nutrition)\w*/],
  ["cap", "#4F86E8", /\b(intern|junior|trainee|apprentice|rookie|runner)\w*/],
  ["beret", "#8B6FE0", /\b(design|creative|art|illustrat|writer|copywrit|story|music|poet|brainstorm|video|photo|film|fashion)\w*/],
  ["antenna", "#FF7A5C", /\b(marketing|growth|social|brand|pr|publicist|campaign|community|influenc|launch|promot|advertis|seo|outreach|hype)\w*/],
  ["headset", "#2FA7A0", /\b(support|success|helpdesk|service|call|sales|recruit|concierge|reception|assistant|operator|dispatch)\w*/],
];
const GLASSES = /\b(engineer|developer|program|code|coding|data|analyst|research|scientist|finance|financ|account|legal|law|counsel|qa|architect|tax|quant|audit|librar|editor|proofread|strateg)\w*/;
const CHESTS: Array<[ChestWear, string, RegExp]> = [
  ["badge", "#5B6B8C", /\b(secur|complian|risk|privacy|guard|safety|audit)\w*/],
  ["heart", "#E8607A", /\b(health|wellness|nurs|doctor|therap|care|medical|fitness)\w*/],
  ["tie", "#2E4A7D", /\b(chief|ceo|cfo|coo|cto|cmo|director|vp|vice|executive|exec|head|president|founder|partner|counsel|officer|banker|lawyer)\w*/],
];
/** What a role changes, read from whatever a person calls it. Each word that leans one way moves that trait, and the
 * first family of words a role belongs to decides what it wears. */
export function roleLook(role: string): RoleLook {
  const text = ` ${role.toLowerCase()} `;
  const temperament: Temperament = { ...EVEN_TEMPERAMENT };
  for (const [trait, direction, words] of TRAITS) {
    const hits = text.match(words)?.length ?? 0;
    temperament[trait] = Math.min(0.96, Math.max(0.04, temperament[trait] + direction * Math.min(hits, 2) * 0.24));
  }
  const head = HEADS.find(([, , words]) => words.test(text));
  const chest = CHESTS.find(([, , words]) => words.test(text));
  const outfit: Outfit = { accent: head?.[1] ?? chest?.[1] ?? PLAIN_OUTFIT.accent };
  if (head) outfit.head = head[0];
  if (GLASSES.test(text)) outfit.glasses = true;
  if (chest) outfit.chest = chest[0];
  return { temperament, outfit };
}
/** The temperament in a person's words. */
export function temperamentWords(t: Temperament): string[] {
  const word = (value: number, low: string, high: string) => (value > 0.62 ? high : value < 0.38 ? low : null);
  return [word(t.energy, "composed", "lively"), word(t.warmth, "reserved", "warm"), word(t.poise, "eager", "senior"), word(t.focus, "loose", "precise")]
    .filter((value): value is string => value !== null);
}
