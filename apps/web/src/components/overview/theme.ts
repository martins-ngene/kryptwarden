"use client";

import { createContext, useContext } from "react";

export type ThemeName = "light" | "dark";

/** Chart colours resolved per theme (SVG presentation attributes can't read CSS vars reliably). */
export const CHART = {
  light: {
    primary: "#1C1C1C",
    ink: "#1C1C1C",
    ink2: "rgba(28,28,28,0.4)",
    grid: "rgba(28,28,28,0.06)",
    dashed: "#A8C5DA",
    areaTop: "rgba(28,28,28,0.10)",
    surface: "#F9F9FA",
    seg: ["#1C1C1C", "rgba(28,28,28,0.4)", "rgba(28,28,28,0.12)"],
    muted: "#C6C7F8",
    track: "rgba(28,28,28,0.08)",
  },
  dark: {
    primary: "#888888",
    ink: "#FFFFFF",
    ink2: "rgba(255,255,255,0.4)",
    grid: "rgba(255,255,255,0.06)",
    dashed: "#A8C5DA",
    areaTop: "rgba(255,255,255,0.10)",
    surface: "#3A3A3A",
    seg: ["#FFFFFF", "rgba(255,255,255,0.45)", "rgba(255,255,255,0.15)"],
    muted: "#6E6E8A",
    track: "rgba(255,255,255,0.10)",
  },
} as const;

export type ChartTokens = (typeof CHART)[ThemeName];

export const ThemeCtx = createContext<ThemeName>("light");
export const useChart = () => CHART[useContext(ThemeCtx)];
export const resolveColor = (c: string, t: ChartTokens) => (c === "PRIMARY" ? t.primary : c);
