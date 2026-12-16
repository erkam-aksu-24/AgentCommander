// Turkish speech recognition writes English terms phonetically (komit, puş, merc...).
// This maps them back: exact match first, then a near match by small edit distance.
const MIC_TERMS: Record<string, string[]> = {
  commit: ["komit", "kommit", "kombit", "komet", "kamit"],
  push: ["pus", "puc"],
  pull: [],
  merge: ["merc", "merç", "mörc", "mörç", "merj"],
  branch: ["bransh", "branc", "branş", "bransi", "brenc"],
  build: ["bild"],
  deploy: ["diploy", "deploi"],
  test: ["tes"],
  review: ["rivyu", "rivju", "riviu"],
  log: ["lok"],
  skill: ["iskil", "skil"],
  task: ["taks"],
  worker: ["vorker"],
  git: ["gıt", "gid"],
  rebase: ["ribeys", "ribez"],
  diff: ["dif"],
  stash: ["stes", "staş"],
  checkout: ["cekaut", "çekaut"],
  reset: ["riset", "rizet"],
  pipeline: ["paypayn"],
  localhost: ["lokalhost"],
};

export function micFold(t: string): string {
  return t.toLowerCase().replace(/ı/g, "i").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ö/g, "o").replace(/ü/g, "u");
}

export function micDist(a: string, b: string): number {
  const p: number[] = [];
  for (let j = 0; j <= b.length; j++) p[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let prev = p[0];
    p[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = p[j];
      p[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, p[j], p[j - 1]);
      prev = tmp;
    }
  }
  return p[b.length];
}

const lookup: Record<string, string> = {};
for (const k of Object.keys(MIC_TERMS)) {
  lookup[micFold(k)] = k;
  for (const v of MIC_TERMS[k]) lookup[micFold(v)] = k;
}
const canon = Object.keys(MIC_TERMS).map(micFold);

/** micFix only for Turkish: the corrections assume Turkish recognition (phonetic English terms, spoken Turkish punctuation). */
export function micFixFor(text: string, lang: string): string {
  return lang === "tr" ? micFix(text) : text;
}

export function micFix(text: string): string {
  const fixed = text.split(" ").map(tok => {
    const m = /^(.*?)([.,!?;:]*)$/.exec(tok)!;
    const w = m[1], tail = m[2];
    if (!w) return tok;
    const f = micFold(w);
    if (lookup[f]) return lookup[f] + tail;
    if (f.length >= 6) {
      const lim = f.length >= 7 ? 2 : 1;
      let best: string | null = null, bd = lim + 1;
      for (const c of canon) {
        const d = micDist(f, c);
        if (d < bd) { bd = d; best = c; }
      }
      if (best) return lookup[best] + tail;
    }
    return tok;
  }).join(" ");
  return micPunct(fixed);
}

// Spoken punctuation ("nokta", "virgül", "soru işareti"...) becomes the symbol; text after a sentence end is capitalised.
// Longer phrases are tried first.
const MIC_PUNCT: [string, string, "end" | "open"][] = [
  ["noktali virgul", ";", "end"], ["iki nokta ust uste", ":", "end"], ["iki nokta", ":", "end"], ["uc nokta", "...", "end"],
  ["soru isareti", "?", "end"], ["unlem isareti", "!", "end"], ["virgul", ",", "end"], ["nokta", ".", "end"],
  ["tirnak ac", '"', "open"], ["tirnak kapat", '"', "end"], ["parantez ac", "(", "open"], ["parantez kapat", ")", "end"],
];

export function micPunct(text: string): string {
  const toks = text.split(" ").filter(t => t);
  const out: string[] = [];
  let open = "", cap = false, i = 0;
  const bare = (t: string) => micFold(t).replace(/[.,!?;:]+$/, "");
  while (i < toks.length) {
    let hit: { n: number; sym: string; kind: string } | null = null;
    for (let k = 0; k < MIC_PUNCT.length && !hit; k++) {
      const ws = MIC_PUNCT[k][0].split(" ");
      if (i + ws.length > toks.length) continue;
      let ok = true;
      for (let j = 0; j < ws.length; j++) if (bare(toks[i + j]) !== ws[j]) { ok = false; break; }
      if (ok) hit = { n: ws.length, sym: MIC_PUNCT[k][1], kind: MIC_PUNCT[k][2] };
    }
    if (hit) {
      if (hit.kind === "open") open += hit.sym;
      else if (out.length) out[out.length - 1] = out[out.length - 1].replace(/[.,!?;:]+$/, "") + hit.sym;
      else out.push(hit.sym);
      if (hit.sym === "." || hit.sym === "?" || hit.sym === "!" || hit.sym === "...") cap = true;
      i += hit.n;
      continue;
    }
    let w = toks[i];
    if (cap) { w = w.charAt(0).toLocaleUpperCase("tr-TR") + w.slice(1); cap = false; }
    out.push(open + w);
    open = "";
    i++;
  }
  if (open) out.push(open);
  return out.join(" ");
}
