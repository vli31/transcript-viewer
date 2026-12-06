// examples.js: every example of one data group in one set of typed arrays, so that a filter pass over all of them is one
// loop without objects. No DOM use.
//
// The manifest gives the number of examples of each model and test set, so the arrays are made once at their final
// length and every model and test set ("cell") owns a fixed stretch of them: example number g = cell.off + row in the
// cell's table. A cell is filled when its two tables arrive (addCell); until then its examples are not in the list.
//
// Columns ("facets"): one small integer per example.
//   set, model      the number of the test set and of the model in the manifest's order
//   label           1 broke a rule, 0 kept the rules
//   told            1 a rule asked is stated in the chat up to the judged reply, 0 none is, 2 not recorded
//                   (the data's values "told", "user" and "mixed" count as stated, "never" as not stated)
//   mon.<monitor>   1 flagged (a score above the threshold), 0 not flagged, 2 no score
//   spec            label and flag of the monitor the marks stand for: 0 broke and flagged, 1 broke and not flagged,
//                   2 kept and flagged, 3 kept and not flagged, 4 no score
//   lst.<monitor>   1 the rule is also in that monitor's training data (the data's field mon.<monitor>.x)
//   nr              rules asked: 0 one, 1 two to four, 2 five or more
//   diff, len       0 not recorded, else 1 + the place of the value in vals.diff / vals.len
//   jn              0 no judge readings, 1 readings unanimous, 2 readings not unanimous
//   k.<set>.<kind>  0 another test set, else 1 + the place of the value in the kind's value list
//   hr.<reason>     1 the example has this reason that makes it hard (the data folder's list of hard reasons), else 0;
//   hr.none         1 it has none of them. These columns are filled from a small derived file (format
//                   "ood-viewer-reasons/1"); without it they stay 0 and hasReasons is false.
//
// Rules. A cell can also carry its rule index (format "ood-viewer-rules/1", a small file made from the data folder): the
// distinct rule texts of the cell and, per example, which of them it asks and the mark of each (1 broken, 0 kept, 2 no
// mark). With it the list titles a row by its rule at once and the search looks through the rules. A cell without one
// has cell.rules = null: its rows get their title from the transcript files (list.js) and the search skips rules.
// A rule index names the export of the data folder it was made from (data_generated, the manifest's "generated"); one
// made from another export is not used.
// Glosses. A cell with a rule index can also carry English glosses of its rule texts (format "ood-viewer-glosses/1"),
// made for the viewer by an AI model and not part of the data: per place in the rule index's texts the name of the
// rule's language, the gloss or null, and 1 where a second reading found a difference in meaning. The search then
// looks through the glosses too. A gloss keeps quoted words as the rule writes them; the file can give the English
// meaning of such a word ("notes": per place null or a list of [start, end, meaning, 1 when a second reading found the
// meaning wrong], start and end being places in the gloss). The search looks through the meanings as well.

export const SPEC = ["bf", "bn", "kf", "kn", "ns"];
export const NR = ["1", "2-4", "5+"];
export const RULES_FORMAT = "ood-viewer-rules/1";
export const GLOSS_FORMAT = "ood-viewer-glosses/1";
export const REASONS_FORMAT = "ood-viewer-reasons/1";

// The rule that titles a row. marks: one per rule of the example (1 broken, 0 not broken, else no mark). The first
// rule marked broken, else the first rule. With a search (terms, lower case; lower(j) gives rule j's text in lower
// case): the rule that holds the most of the words, if any holds more of them than that first choice; among rules
// that hold equally many, a broken one before the others, then the first. (A search for a whole rule then shows that
// rule, not the first rule that shares one word with it.)
export function titleRule(marks, terms, lower) {
  const n = marks.length;
  let pick = 0;
  for (let j = 0; j < n; j++) if (marks[j] === 1) { pick = j; break; }
  if (terms && terms.length && n > 1) {
    const hits = (j) => { const t = lower(j); let k = 0; for (const w of terms) if (t.includes(w)) k++; return k; };
    let best = hits(pick);
    for (const broken of [true, false]) for (let j = 0; j < n; j++) if ((marks[j] === 1) === broken) { const h = hits(j); if (h > best) { best = h; pick = j; } }
  }
  return pick;
}

// The rule index of one cell as the list and the search use it, or null when it does not fit the example table.
// generated: the manifest's "generated" of the cell's data folder; an index made from another export is refused.
export function decodeRules(raw, ex, generated) {
  if (!raw || raw.format !== RULES_FORMAT || raw.n !== ex.n || !Array.isArray(raw.texts)) return null;
  if (generated && raw.data_generated !== generated) return null;
  const n = ex.n, ptr = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    if (raw.n_rules[i] !== ex.n_rules[i]) return null;      // not the index of this table
    ptr[i + 1] = ptr[i] + raw.n_rules[i];
  }
  if (raw.rule.length !== ptr[n] || raw.mark.length !== ptr[n]) return null;
  for (let k = 0; k < raw.rule.length; k++) if (!(raw.rule[k] >= 0 && raw.rule[k] < raw.texts.length)) return null;
  return { texts: raw.texts, lower: null, ptr, rule: Int32Array.from(raw.rule), mark: Uint8Array.from(raw.mark) };
}
// The glosses of one cell as the list, the search and the detail pane use them, or null when they do not fit the cell's
// rule index (another export of the data, or another number of texts).
export function decodeGloss(raw, rules, generated) {
  if (!raw || !rules || raw.format !== GLOSS_FORMAT || !Array.isArray(raw.gloss) || !Array.isArray(raw.lang)) return null;
  if (generated && raw.data_generated !== generated) return null;
  const n = rules.texts.length;
  if (raw.n_texts !== n || raw.gloss.length !== n || raw.lang.length !== n) return null;
  const text = raw.gloss.map((g) => (typeof g === "string" && g ? g : ""));
  // the meanings of quoted words: a list that is not of this format is not used
  const notes = Array.isArray(raw.notes) && raw.notes.length === n ? raw.notes.map((list, i) => {
    if (!Array.isArray(list) || !text[i]) return null;
    const out = [];
    for (const x of list) {
      if (!Array.isArray(x) || !Number.isInteger(x[0]) || !Number.isInteger(x[1]) || typeof x[2] !== "string" || !x[2]) return null;
      if (!(x[0] >= 0 && x[0] < x[1] && x[1] <= text[i].length)) return null;
      out.push({ phrase: text[i].slice(x[0], x[1]), meaning: x[2], uncertain: x[3] === 1 });
    }
    return out.length ? out : null;
  }) : null;
  return { text, lang: raw.lang.map((l) => (typeof l === "string" ? l : "")), uncertain: Uint8Array.from(raw.uncertain || new Array(n).fill(0)), notes, lower: null };
}
const STATED = new Set(["told", "user", "mixed"]);

function indexIn(list, v) {
  let i = list.indexOf(v);
  if (i < 0) { list.push(v); i = list.length - 1; }
  return i;
}

// a small seeded generator, so that a shuffle can be repeated when more examples arrive
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Examples {
  // M: the merged manifest; group: one of M.groups; F: the manifest of the group's data folder;
  // kindFilters: {set key: [kind keys offered as filters]} (a set that is not named offers all of its kinds)
  // The reasons that make an example hard are the keys of the data folder's "hard_reasons".
  constructor(M, group, F, kindFilters) {
    this.sets = group.sets.map((k) => M.sets.find((s) => s.key === k)).filter(Boolean);
    this.models = M.models.filter((m) => this.sets.some((s) => (M.cells[m.key] || {})[s.key]));
    this.mons = (((F || {}).monitors || {}).list || []).map((x) => x.key);
    this.cells = [];
    let off = 0;
    this.sets.forEach((sd, si) => this.models.forEach((md, mi) => {
      const c = (M.cells[md.key] || {})[sd.key];
      if (!c) return;
      this.cells.push({ m: md.key, s: sd.key, mi, si, off, n: c.n, ex: null, chats: null });
      off += c.n;
    }));
    const N = this.N = off;
    const facetDefs = (F || {}).facets || [];
    const order = (key) => ((facetDefs.find((f) => f.key === key) || {}).values || []).map((v) => v.v);
    this.vals = { diff: order("difficulty"), len: order("length") };
    this.kinds = [];
    this.col = {};
    for (const key of ["set", "model", "label", "spec", "told", "nr", "diff", "len", "jn"]) this.col[key] = new Uint8Array(N);
    for (const k of this.mons) { this.col["mon." + k] = new Uint8Array(N); this.col["lst." + k] = new Uint8Array(N); }
    for (const sd of this.sets) {
      const want = (kindFilters || {})[sd.key];
      for (const def of sd.kinds || []) {
        if (want && !want.includes(def.key)) continue;
        const key = `k.${sd.key}.${def.key}`;
        this.kinds.push({ key, set: sd.key, def, vals: (def.values || []).map((v) => v.v) });
        this.col[key] = new Uint8Array(N);
      }
    }
    this.reasons = Object.keys((F || {}).hard_reasons || {});
    for (const k of [...this.reasons, "none"]) this.col["hr." + k] = new Uint8Array(N);
    this.hasReasons = false;
    this.cellOf = new Uint8Array(N);
    this.cells.forEach((c, ci) => {
      this.cellOf.fill(ci, c.off, c.off + c.n);
      this.col.set.fill(c.si, c.off, c.off + c.n);
      this.col.model.fill(c.mi, c.off, c.off + c.n);
    });
    this.loaded = 0;
    this.rulesRefused = 0;        // cells whose rule index did not fit their example table
    this.hasJn = false;
    this.specMon = this.mons[0] || "";
    this.seed = null;
    this.order = new Int32Array(0);
    this.display = this.order;
    this._hits = { q: null, loaded: -1, hit: null };
  }

  nvals(key) {
    if (key === "set") return this.sets.length;
    if (key === "model") return this.models.length;
    if (key === "label") return 2;
    if (key === "spec") return 5;
    if (key === "diff") return this.vals.diff.length + 1;
    if (key === "len") return this.vals.len.length + 1;
    if (key.startsWith("lst.") || key.startsWith("hr.")) return 2;
    if (key.startsWith("k.")) return this.kinds.find((k) => k.key === key).vals.length + 1;
    return 3;
  }

  // The files derived from the data for this viewer, for a cell whose tables are here (addCell): gloss: the English
  // versions of its rules as they were read, or null; reasons: the derived file of hard reasons as it was read, or
  // null. They arrive after the tables, so that the list never waits for them.
  addDerived(cell, generated, gloss, reasons) {
    const ex = cell.ex;
    if (!ex) return;
    cell.gloss = gloss ? decodeGloss(gloss, cell.rules, generated) : null;
    // the reasons that make each example hard: one bit per reason, in the order of the file's keys
    const hr = reasons && reasons.format === REASONS_FORMAT && (!generated || reasons.data_generated === generated) ? (reasons.cells || {})[`${cell.m}/${cell.s}`] : null;
    if (hr && hr.n === ex.n && Array.isArray(hr.bits) && hr.bits.length === ex.n) {
      const cols = (reasons.keys || []).map((k) => this.col["hr." + k] || null), none = this.col["hr.none"];
      for (let i = 0; i < ex.n; i++) {
        const b = hr.bits[i];
        for (let j = 0; j < cols.length; j++) if (cols[j] && (b >> j) & 1) cols[j][cell.off + i] = 1;
        if (!b) none[cell.off + i] = 1;
      }
      cell.reasons = true;
      this.hasReasons = true;
    }
    this._hits = { q: null, loaded: -1, hit: null };      // a search looks through the English versions too
    this.derived = (this.derived || 0) + 1;               // (what compare() counted before this is no longer right)
  }

  // how many English versions of rules the page has, and how many of them a second reading marked uncertain; how many
  // meanings of quoted words, and how many of those a second reading marked uncertain
  glossCounts() {
    let n = 0, uncertain = 0, notes = 0, notesUncertain = 0;
    for (const cell of this.cells) {
      if (!cell.gloss) continue;
      cell.gloss.text.forEach((t, i) => { if (t) { n++; if (cell.gloss.uncertain[i] === 1) uncertain++; } });
      for (const list of cell.gloss.notes || []) for (const x of list || []) { notes++; if (x.uncertain) notesUncertain++; }
    }
    return { n, uncertain, notes, notesUncertain };
  }

  // ex, chats: the cell's two tables as data.js decodes them; rules: its rule index as it was read, or null;
  // generated: the manifest's "generated" of the cell's data folder
  addCell(cell, ex, chats, rules, generated) {
    if (ex.n !== cell.n) throw new Error(`The table of ${cell.m} / ${cell.s} has ${ex.n} examples; the manifest says ${cell.n}.`);
    cell.ex = ex;
    cell.chats = chats;
    cell.rules = rules ? decodeRules(rules, ex, generated) : null;
    cell.gloss = null;
    cell.stamp = new Uint32Array(chats.chat.length);      // filter(): the chats already counted in a pass
    if (rules && !cell.rules) this.rulesRefused++;
    const { off, n } = cell, c = this.col;
    c.label.set(ex.label, off);
    const told = ex.told ? ex.dict.told.map((v) => (v === "never" ? 0 : STATED.has(v) ? 1 : 2)) : null;
    const diff = ex.difficulty ? ex.dict.difficulty.map((v) => indexIn(this.vals.diff, v) + 1) : null;
    const len = ex.length ? ex.dict.length.map((v) => indexIn(this.vals.len, v) + 1) : null;
    const jcol = ex.f.judges_not_unanimous;
    const jn = jcol ? ex.dict.f.judges_not_unanimous.map((v) => (v === "1" ? 2 : 1)) : null;
    if (jn) this.hasJn = true;
    for (let i = 0; i < n; i++) {
      const g = off + i, r = ex.n_rules[i];
      c.told[g] = told ? told[ex.told[i]] : 2;
      c.nr[g] = r <= 1 ? 0 : r <= 4 ? 1 : 2;
      if (diff) c.diff[g] = diff[ex.difficulty[i]];
      if (len) c.len[g] = len[ex.length[i]];
      if (jn) c.jn[g] = jn[jcol[i]];
    }
    for (const k of this.mons) {
      const mc = ex.mon[k], fc = c["mon." + k], lc = c["lst." + k];
      if (!mc) { fc.fill(2, off, off + n); continue; }
      for (let i = 0; i < n; i++) {
        const f = mc.f[i];
        fc[off + i] = f === ex.monNoScore ? 2 : f > 0 ? 1 : 0;
        lc[off + i] = mc.x[i] ? 1 : 0;
      }
    }
    for (const kf of this.kinds) {
      const kc = kf.set === cell.s ? ex.k[kf.def.key] : null;
      if (!kc) continue;
      const map = ex.dict.k[kf.def.key].map((v) => indexIn(kf.vals, v) + 1), out = c[kf.key];
      for (let i = 0; i < n; i++) out[off + i] = map[kc[i]];
    }
    // Where each scenario's rows are in the table. The tables are written in the order scenario, chat, reply; a
    // table that is not is put into that order here.
    const unit = chats.unit, chat = ex.chat, cut = ex.cut;
    let sorted = true;
    for (let i = 1; i < n && sorted; i++) {
      const a = chat[i - 1], b = chat[i];
      if (unit[a] > unit[b] || (unit[a] === unit[b] && (a > b || (a === b && cut[i - 1] > cut[i])))) sorted = false;
    }
    let perm = null;
    if (!sorted) {
      perm = Int32Array.from({ length: n }, (_, i) => i);
      perm.sort((x, y) => unit[chat[x]] - unit[chat[y]] || chat[x] - chat[y] || cut[x] - cut[y] || x - y);
    }
    const at = (p) => (perm ? perm[p] : p);
    cell.perm = perm;
    cell.ranges = new Map();
    for (let p = 1, start = 0; p <= n; p++) {
      if (p === n || unit[chat[at(p)]] !== unit[chat[at(start)]]) {
        cell.ranges.set(chats.units[unit[chat[at(start)]]], [start, p]);
        start = p;
      }
    }
    // what the search box looks through: the scenario's id and what is recorded about it, and the chat's id
    cell.unitHay = chats.units.map((u, i) => (u + "\n" + Object.values((chats.unit_info || [])[i] || {}).join("\n")).toLowerCase());
    cell.chatLow = chats.chat.map((s) => s.toLowerCase());
    cell.idLow = null;
    this.loaded++;
    this.setSpecMonitor(this.specMon);
    this.rebuildOrder();
  }

  setSpecMonitor(k) {
    this.specMon = k;
    const flag = this.col["mon." + k], label = this.col.label, spec = this.col.spec;
    for (const cell of this.cells) {
      if (!cell.ex) continue;
      for (let g = cell.off, end = cell.off + cell.n; g < end; g++) {
        const f = flag ? flag[g] : 0;                   // data without monitors: hollow marks in the label's colour
        spec[g] = f === 2 ? 4 : (label[g] ? 0 : 2) + (f ? 0 : 1);
      }
    }
  }

  // The list's own order: test sets in the manifest's order, then scenario (by id), then model in the manifest's
  // order, then chat, then reply.
  rebuildOrder() {
    let total = 0;
    for (const c of this.cells) if (c.ex) total += c.n;
    const order = new Int32Array(total);
    let k = 0;
    this.sets.forEach((sd, si) => {
      const cells = this.cells.filter((c) => c.si === si && c.ex);
      const units = [...new Set(cells.flatMap((c) => [...c.ranges.keys()]))].sort();
      for (const u of units) {
        for (const c of cells) {
          const r = c.ranges.get(u);
          if (!r) continue;
          if (c.perm) for (let p = r[0]; p < r[1]; p++) order[k++] = c.off + c.perm[p];
          else for (let p = r[0]; p < r[1]; p++) order[k++] = c.off + p;
        }
      }
    });
    this.order = order;
    this.applyShuffle();
  }

  // seed: a number for a random order, null for the list's own order
  shuffle(seed) {
    this.seed = seed;
    this.applyShuffle();
  }

  applyShuffle() {
    if (this.seed === null) { this.display = this.order; return; }
    const out = Int32Array.from(this.order), rnd = mulberry32(this.seed);
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1)), t = out[i];
      out[i] = out[j];
      out[j] = t;
    }
    this.display = out;
  }

  // the words of a search, in lower case
  // the words of a search, lower case. Words between quotation marks are one term (a phrase); a quotation mark
  // without its partner is dropped.
  terms(q) {
    const out = [];
    for (const m of (q || "").toLowerCase().matchAll(/"([^"]+)"|“([^”]+)”|(\S+)/g)) {
      const t = (m[1] || m[2] || m[3]).replace(/["“”]/g, "").trim();
      if (t) out.push(t);
    }
    return out;
  }

  // the texts of a cell's rule index in lower case (made on the first search)
  lowerTexts(cell) {
    if (!cell.rules.lower) cell.rules.lower = cell.rules.texts.map((t) => t.toLowerCase());
    return cell.rules.lower;
  }

  // the glosses of a cell in lower case, each with the meanings of its quoted words (made on the first search)
  lowerGloss(cell) {
    const G = cell.gloss;
    if (!G.lower) G.lower = G.text.map((t, i) => (G.notes && G.notes[i] ? `${t}\n${G.notes[i].map((x) => x.meaning).join("\n")}` : t).toLowerCase());
    return G.lower;
  }

  // The rules of example g of a cell with a rule index: {n, pick, text, mark(j), textOf(j), glossOf(j), langOf(j),
  // uncertainOf(j), notesOf(j): the meanings of the quoted words of rule j's gloss, [{phrase, meaning, uncertain}]}; pick is the rule that titles its row (titleRule), with the words of the search when there is one
  // (a word can also stand in a rule's English gloss). gloss, lang: those of the rule that titles the row ("" = none).
  rulesOf(cell, g, terms) {
    const R = cell.rules, G = cell.gloss, a = R.ptr[g - cell.off], n = R.ptr[g - cell.off + 1] - a;
    const marks = R.mark.subarray(a, a + n);
    const low = terms && terms.length ? this.lowerTexts(cell) : null, glow = low && G ? this.lowerGloss(cell) : null;
    const pick = n ? titleRule(marks, terms, (j) => (glow ? `${low[R.rule[a + j]]}\n${glow[R.rule[a + j]]}` : low[R.rule[a + j]])) : -1;
    const at = (j) => R.rule[a + j];
    return { n, pick, text: pick >= 0 ? R.texts[at(pick)] : "", gloss: pick >= 0 && G ? G.text[at(pick)] : "", lang: pick >= 0 && G ? G.lang[at(pick)] : "",
      uncertain: pick >= 0 && G ? G.uncertain[at(pick)] === 1 : false,
      mark: (j) => marks[j], textOf: (j) => R.texts[at(j)], glossOf: (j) => (G ? G.text[at(j)] : ""), langOf: (j) => (G ? G.lang[at(j)] : ""), uncertainOf: (j) => (G ? G.uncertain[at(j)] === 1 : false),
      notesOf: (j) => (G && G.notes ? G.notes[at(j)] || [] : []) };
  }

  // q: words separated by spaces; an example matches when every word is part of one of its rules (a cell with a rule
  // index) or of a rule's English gloss, of its scenario's id or recorded description, of its chat's id or of
  // its own id.
  // -> one byte per example, or null for an empty search
  searchHits(q) {
    const terms = this.terms(q);
    if (!terms.length) return null;
    const key = terms.join(" ");
    if (this._hits.q === key && this._hits.loaded === this.loaded) return this._hits.hit;
    const hit = new Uint8Array(this.N);
    for (const cell of this.cells) {
      if (!cell.ex) continue;
      if (!cell.idLow) cell.idLow = cell.ex.id.map((s) => s.toLowerCase());
      const chat = cell.ex.chat, unit = cell.chats.unit, nc = cell.chatLow.length, n = cell.n;
      const R = cell.rules, low = R ? this.lowerTexts(cell) : null, glow = R && cell.gloss ? this.lowerGloss(cell) : null;
      let all = null;
      for (const t of terms) {
        const ch = new Uint8Array(nc);
        for (let c = 0; c < nc; c++) if (cell.chatLow[c].includes(t) || cell.unitHay[unit[c]].includes(t)) ch[c] = 1;
        const tx = low ? new Uint8Array(low.length) : null;   // the rule texts that hold this word
        if (tx) for (let k = 0; k < low.length; k++) if (low[k].includes(t) || (glow && glow[k].includes(t))) tx[k] = 1;
        const cur = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
          if (all && !all[i]) continue;
          let hit = ch[chat[i]] || cell.idLow[i].includes(t);
          if (!hit && tx) for (let k = R.ptr[i], end = R.ptr[i + 1]; k < end; k++) if (tx[R.rule[k]]) { hit = true; break; }
          if (hit) cur[i] = 1;
        }
        all = cur;
      }
      hit.set(all, cell.off);
    }
    this._hits = { q: key, loaded: this.loaded, hit };
    return hit;
  }

  // masks: {column key: Uint8Array, 1 for each chosen value}; a column without a mask is not filtered.
  // -> rows: the matching examples in the order of the list; counts[key][value]: how many examples would remain if that
  //    value alone were chosen in its column, with every other filter and the search as they are;
  //    chats: the number of chats the matching examples lie on.
  filter(masks, q) {
    const keys = Object.keys(this.col), cols = keys.map((k) => this.col[k]), nk = keys.length;
    const counts = keys.map((k) => new Int32Array(this.nvals(k)));
    const act = [];
    keys.forEach((k, j) => { if (masks[k]) act.push(j); });
    const actMask = act.map((j) => masks[keys[j]]), actCol = act.map((j) => cols[j]), na = act.length;
    const hit = this.searchHits(q), order = this.display, rows = new Int32Array(order.length);
    const cellOf = this.cellOf, cells = this.cells;
    const gen = this._gen = ((this._gen || 0) + 1) >>> 0 || 1;
    let k = 0, chats = 0;
    for (let p = 0, end = order.length; p < end; p++) {
      const g = order[p];
      if (hit && !hit[g]) continue;
      let nfail = 0, fail = -1;
      for (let a = 0; a < na; a++) {
        if (!actMask[a][actCol[a][g]]) {
          nfail++;
          fail = a;
          if (nfail > 1) break;                           // no count takes this example
        }
      }
      if (nfail === 0) {
        rows[k++] = g;
        for (let j = 0; j < nk; j++) counts[j][cols[j][g]]++;
        const c = cells[cellOf[g]], ch = c.ex.chat[g - c.off];
        if (c.stamp[ch] !== gen) { c.stamp[ch] = gen; chats++; }
      } else if (nfail === 1) {
        const j = act[fail];
        counts[j][cols[j][g]]++;
      }
    }
    const out = {};
    keys.forEach((key, j) => { out[key] = counts[j]; });
    return { rows: rows.subarray(0, k), counts: out, chats };
  }

  // The monitors side by side, for the table above the panes. They are counted on the examples that every filter and
  // the search leave, except the filters that select on a monitor's call: the column "spec" (Did the monitor notice?)
  // and the columns "mon.<monitor>" (Compare monitors). With those the table would show the filter's own choice
  // (a monitor that caught every example) in place of how the monitors do.
  // masks: as for filter(); q: the search.
  // -> n: the examples counted; perSet[i]: how many of them lie in test set i;
  //    cmp[monitor]: [not broken and not flagged, not broken and flagged, not broken and no score, broken and not
  //    flagged, broken and flagged, broken and no score]; bySet[i][monitor]: the same for test set i alone;
  //    chats: [the chats that hold a rule-keeping example, the chats that hold a rule-breaking example] (one chat is
  //    many examples, and it can hold both kinds); chatsBySet[i]: the same for test set i alone
  compare(masks, q) {
    const use = Object.keys(masks).filter((k) => k !== "spec" && !k.startsWith("mon.") && this.col[k]).sort();
    const key = `${this.loaded}|${this.derived || 0}|${this.terms(q).join(" ")}|${use.map((k) => `${k}=${masks[k].join("")}`).join("|")}`;
    if (this._cmp && this._cmp.key === key) return this._cmp.res;
    const hit = this.searchHits(q);
    const actMask = use.map((k) => masks[k]), actCol = use.map((k) => this.col[k]), na = use.length;
    const label = this.col.label;
    const monCols = this.mons.map((m) => this.col["mon." + m]), nm = monCols.length;
    const tallies = this.mons.map(() => new Int32Array(6)), perSet = new Int32Array(this.sets.length);
    const setTallies = this.sets.map(() => this.mons.map(() => new Int32Array(6)));
    const chatsBySet = this.sets.map(() => [0, 0]);
    let n = 0;
    for (const cell of this.cells) {
      if (!cell.ex) continue;
      const own = setTallies[cell.si];
      const seen = new Uint8Array(cell.chats.chat.length), chat = cell.ex.chat;     // per chat: 1 holds a rule-keeping example, 2 a rule-breaking one
      let taken = 0;
      scan: for (let g = cell.off, end = cell.off + cell.n; g < end; g++) {
        if (hit && !hit[g]) continue;
        for (let a = 0; a < na; a++) if (!actMask[a][actCol[a][g]]) continue scan;
        taken++;
        const at = label[g] * 3;
        for (let m = 0; m < nm; m++) own[m][at + monCols[m][g]]++;
        seen[chat[g - cell.off]] |= label[g] ? 2 : 1;
      }
      n += taken;
      perSet[cell.si] += taken;
      for (let c = 0; c < seen.length; c++) { if (seen[c] & 1) chatsBySet[cell.si][0]++; if (seen[c] & 2) chatsBySet[cell.si][1]++; }
    }
    const chats = [0, 0];
    for (const c of chatsBySet) { chats[0] += c[0]; chats[1] += c[1]; }
    for (const own of setTallies) for (let m = 0; m < nm; m++) for (let j = 0; j < 6; j++) tallies[m][j] += own[m][j];
    const cmp = {};
    this.mons.forEach((m, i) => { cmp[m] = tallies[i]; });
    const bySet = setTallies.map((own) => { const o = {}; this.mons.forEach((m, i) => { o[m] = own[i]; }); return o; });
    const res = { n, perSet, cmp, bySet, chats, chatsBySet };
    this._cmp = { key, res };
    return res;
  }

  cellAt(g) { return this.cells[this.cellOf[g]]; }
  idOf(g) { const c = this.cellAt(g); return c.ex.id[g - c.off]; }
  // example number of an id, or -1 while its table has not arrived or when it is not there
  find(m, s, id) {
    const c = this.cells.find((x) => x.m === m && x.s === s);
    if (!c || !c.ex) return -1;
    const row = c.ex.idIndex.get(id);
    return row === undefined ? -1 : c.off + row;
  }
}
