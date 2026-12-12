import type React from "react";

// Discord renders ```ansi code blocks with a fixed, Solarized-based palette.
// Only a handful of SGR codes are supported: 0 (reset), 1 (bold),
// 4 (underline), 30-37 (foreground) and 40-47 (background). Everything else
// is ignored, matching the client.

export const ansiForegroundColors: Record<number, string> = {
  30: "#4f545c", // gray
  31: "#dc322f", // red
  32: "#859900", // green
  33: "#b58900", // yellow
  34: "#268bd2", // blue
  35: "#d33682", // pink
  36: "#2aa198", // cyan
  37: "#ffffff", // white
};

export const ansiBackgroundColors: Record<number, string> = {
  40: "#002b36", // firefly dark blue
  41: "#cb4b16", // orange
  42: "#586e75", // marble blue
  43: "#657b83", // greyish turquoise
  44: "#839496", // gray
  45: "#6c71c4", // indigo
  46: "#93a1a1", // light gray
  47: "#fdf6e3", // white
};

export interface AnsiStyle {
  bold: boolean;
  underline: boolean;
  fg?: number;
  bg?: number;
}

export interface AnsiSegment {
  text: string;
  style: AnsiStyle;
}

const emptyStyle = (): AnsiStyle => ({ bold: false, underline: false });

// ESC (\u001b) followed by `[`, optional numeric params, and `m`
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape sequences
const sgrRegex = /\u001b\[([\d;]*)m/g;

export const applySgrParams = (style: AnsiStyle, params: string): AnsiStyle => {
  // `ESC[m` is equivalent to `ESC[0m`
  const codes = params === "" ? [0] : params.split(";").map(Number);
  let next = { ...style };
  for (const code of codes) {
    if (Number.isNaN(code)) continue;
    if (code === 0) {
      next = emptyStyle();
    } else if (code === 1) {
      next.bold = true;
    } else if (code === 4) {
      next.underline = true;
    } else if (code in ansiForegroundColors) {
      next.fg = code;
    } else if (code in ansiBackgroundColors) {
      next.bg = code;
    }
  }
  return next;
};

export const parseAnsi = (content: string): AnsiSegment[] => {
  const segments: AnsiSegment[] = [];
  let style = emptyStyle();
  let lastIndex = 0;

  for (const match of content.matchAll(sgrRegex)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      segments.push({ text: content.slice(lastIndex, index), style });
    }
    style = applySgrParams(style, match[1]);
    lastIndex = index + match[0].length;
  }
  if (lastIndex < content.length) {
    segments.push({ text: content.slice(lastIndex), style });
  }

  // Stray escape characters that weren't part of a valid SGR sequence are
  // not displayed by Discord
  return segments
    .map((s) => ({ ...s, text: s.text.replaceAll("\u001b", "") }))
    .filter((s) => s.text.length > 0);
};

const isPlain = (style: AnsiStyle) =>
  !style.bold &&
  !style.underline &&
  style.fg === undefined &&
  style.bg === undefined;

export const renderAnsi = (content: string): React.ReactNode[] =>
  parseAnsi(content).map((segment, i) => {
    const { style, text } = segment;
    if (isPlain(style)) return text;

    const css: React.CSSProperties = {};
    if (style.bold) css.fontWeight = 700;
    if (style.underline) css.textDecoration = "underline";
    if (style.fg !== undefined) css.color = ansiForegroundColors[style.fg];
    if (style.bg !== undefined) {
      css.backgroundColor = ansiBackgroundColors[style.bg];
    }
    return (
      <span key={`ansi-${i}`} style={css} data-ansi>
        {text}
      </span>
    );
  });
