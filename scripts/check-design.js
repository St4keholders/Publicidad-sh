// scripts/check-design.js
const fs = require("fs");
const path = require("path");

const DIRS_TO_CHECK = ["app", "components"];
const EXTENSIONS = [".tsx", ".jsx", ".ts", ".js", ".css"];

// Allowed palette from PLAN.md §10 (case-insensitive)
const ALLOWED_HEX = new Set([
  "#FFFFFF",
  "#FAFAFA",
  "#E5E5E5",
  "#0A0A0A",
  "#525252",
  "#A3A3A3",
  "#15803D",
  "#B45309",
  "#B91C1C",
]);

// Emoji regex matching standard emojis
const EMOJI_REGEX =
  /[\u{1F300}-\u{1F5FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

// Hex color regex (#RGB, #RRGGBB, #RRGGBBAA)
const HEX_COLOR_REGEX = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;

// Forbidden patterns
const FORBIDDEN_PATTERNS = [
  { regex: /bg-gradient/i, name: "Degradados (bg-gradient)" },
  { regex: /linear-gradient/i, name: "Degradados (linear-gradient)" },
  { regex: /from-[a-z]+-\d+/i, name: "Degradados Tailwind (from-...)" },
  { regex: /to-[a-z]+-\d+/i, name: "Degradados Tailwind (to-...)" },
  { regex: /shadow-(?:md|lg|xl|2xl)/i, name: "Sombras grandes (shadow-md/lg/xl/2xl)" },
  { regex: /font-(?:serif|mono|display|comic)/i, name: "Tipografía no autorizada (solo Geist Sans)" },
  {
    regex: /bg-(?:blue|indigo|purple|pink|cyan|violet|fuchsia|rose|orange)-(?:400|500|600|700)/i,
    name: "Colores llamativos no autorizados",
  },
];

const errors = [];

function normalizeHex(hex) {
  const upper = hex.toUpperCase();
  if (upper.length === 4) {
    return `#${upper[1]}${upper[1]}${upper[2]}${upper[2]}${upper[3]}${upper[3]}`;
  }
  return upper;
}

function scanDir(dir) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== ".next") {
        scanDir(fullPath);
      }
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      if (EXTENSIONS.includes(ext)) {
        checkFile(fullPath);
      }
    }
  }
}

function checkFile(filePath) {
  if (filePath.includes(".test.") || filePath.includes("__tests__")) return;
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
      return;
    }

    // Check emoji
    if (EMOJI_REGEX.test(line) && !filePath.includes("seed")) {
      errors.push(`${filePath}:${idx + 1} - Emoji encontrado en la interfaz`);
    }

    // Check forbidden patterns
    for (const pat of FORBIDDEN_PATTERNS) {
      if (pat.regex.test(line)) {
        errors.push(`${filePath}:${idx + 1} - ${pat.name}`);
      }
    }

    // Check hex colors outside §10 palette (ignore HTML entities like &#123; or URL fragments)
    const strippedLine = line.replace(/&#[0-9a-fA-F]+;/g, "").replace(/https?:\/\/[^\s"'`]+/g, "");
    const matches = strippedLine.match(HEX_COLOR_REGEX);
    if (matches) {
      for (const hex of matches) {
        const normalized = normalizeHex(hex);
        if (!ALLOWED_HEX.has(normalized)) {
          errors.push(
            `${filePath}:${idx + 1} - Color hex fuera de la paleta §10: ${hex}`
          );
        }
      }
    }
  });
}

DIRS_TO_CHECK.forEach((dir) => scanDir(path.resolve(process.cwd(), dir)));

if (errors.length > 0) {
  console.error("Fallos en la verificación de diseño (check:design):");
  errors.forEach((e) => console.error("  - " + e));
  process.exit(1);
} else {
  console.log(
    "OK: Verificación de diseño completada (paleta §10, sin degradados, Geist Sans, sin emojis en UI)."
  );
  process.exit(0);
}
