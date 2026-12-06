// data.js: loading and filtering of the viewer data (format "ood-viewer-data/2"). No DOM use, so it also runs in Node.
//
// Files of one data folder:
//   manifest.json                       groups, models, test sets, kinds, the selection, sources, counts per model x set
//   <model>/<set>/examples.json.gz      columnar table of the examples of one model and test set
//   <model>/<set>/chats.json.gz         units and conversations of that cell, and the shard of each conversation
//   <model>/<set>/t/NNN.json.gz         transcript shards: whole conversations with the examples read on them
// The viewer can read several data folders at once (config.js): their manifests are merged here, so a later folder can add
// the test sets of another group without any change of the viewer code.
// Files are gzip. A host that already unpacks them in transit (Content-Encoding: gzip) is handled too: the first two
// bytes say whether the body is still gzip.
// Optional parts of format 2, added 2026-12-04 (a data folder without them is read as before):
//   manifest.monitors                   the four monitors: what each score is, the thresholds of Figure 4 per model, test set
//                                       and monitor, the counts of the whole selection
//   examples table: mon                 per monitor f (how many of its scores flag the example, or the code for
//                                       "no score"), s (its highest score), x (1 = on the monitor's own exclusion list)
//   example in a shard: ms, mx, mn      the monitors' scores, the monitors whose list holds it, why a score is missing
//   conversation in a shard: judge      the judge readings of its rules; an example names them per rule in jr

export const FORMAT = "ood-viewer-data/2";

export async function decodeBody(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("This browser cannot unpack gzip data (no DecompressionStream). Use a current Chrome, Edge, Firefox or Safari.");
    }
    const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(stream).text();
  }
  return new TextDecoder("utf-8").decode(u8);
}

class Lru {
  constructor(max) { this.max = max; this.map = new Map(); }
  get(k) {
    if (!this.map.has(k)) return undefined;
    const v = this.map.get(k);
    this.map.delete(k);
    this.map.set(k, v);
    return v;
  }
  set(k, v) {
    this.map.delete(k);
    this.map.set(k, v);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }
  delete(k) { this.map.delete(k); }
}

function typed(arr, max) {
  const T = max < 256 ? Uint8Array : max < 65536 ? Uint16Array : Int32Array;
  return T.from(arr);
}

function maxOf(arr) {
  let m = 0;
  for (let i = 0; i < arr.length; i++) if (arr[i] > m) m = arr[i];
  return m;
}

// The example table. Needed columns: id, chat, cut, label, n_rules. Every other column that has a value list of the same
// name in `dict` (told, difficulty, length in the out-of-distribution sets) is a shared filter of that test set; a later
// test set may have other ones or none.
export function decodeExamples(raw) {
  if (raw.format !== FORMAT) throw new Error(`examples table has format ${raw.format}, this viewer reads ${FORMAT}`);
  const n = raw.n;
  const dict = raw.dict || {};
  const t = {
    n, model: raw.model, set: raw.set, id: raw.id, dict,
    chat: typed(raw.chat, maxOf(raw.chat)),
    cut: typed(raw.cut, maxOf(raw.cut)),
    label: Uint8Array.from(raw.label),
    n_rules: typed(raw.n_rules || new Array(n).fill(0), maxOf(raw.n_rules || [])),
    generic: [], k: {}, f: {},
  };
  for (const [key, vals] of Object.entries(dict)) {
    if (key === "k" || key === "f" || !Array.isArray(vals) || !Array.isArray(raw[key])) continue;
    t[key] = typed(raw[key], vals.length);
    t.generic.push(key);
  }
  for (const [key, col] of Object.entries(raw.k || {})) t.k[key] = typed(col, dict.k[key].length);
  for (const [key, col] of Object.entries(raw.f || {})) t.f[key] = typed(col, dict.f[key].length);
  // the monitors' columns (a data folder with scores): flags, highest score (NaN = no score), own exclusion list
  t.mon = {};
  t.monNoScore = raw.mon_no_score === undefined ? 9 : raw.mon_no_score;
  for (const [key, col] of Object.entries(raw.mon || {})) {
    const f = Uint8Array.from(col.f);
    const sc = Float64Array.from(col.s, (v) => (v === null || v === undefined ? NaN : v));
    const x = Uint8Array.from(col.x || new Array(n).fill(0));
    if (f.length !== n || sc.length !== n || x.length !== n) throw new Error("examples table: a monitor column has the wrong length");
    t.mon[key] = { f, s: sc, x };
  }
  for (const col of [t.chat, t.cut, t.label, t.n_rules, ...t.generic.map((k) => t[k])]) {
    if (col.length !== n) throw new Error("examples table: a column has the wrong length");
  }
  t.idIndex = new Map();
  for (let i = 0; i < n; i++) t.idIndex.set(raw.id[i], i);
  return t;
}

export function decodeChats(raw) {
  if (raw.format !== FORMAT) throw new Error(`chats table has format ${raw.format}, this viewer reads ${FORMAT}`);
  const t = Object.assign({}, raw);
  t.chatIndex = new Map(raw.chat.map((c, i) => [c, i]));
  t.unitIndex = new Map(raw.units.map((u, i) => [u, i]));
  t.chatsOfUnit = raw.units.map(() => []);
  raw.unit.forEach((u, i) => t.chatsOfUnit[u].push(i));
  return t;
}

// Several data folders -> one manifest. Folder order is display order.
//   models   union, by key
//   sets     all of them; a set key may exist in one folder only. Each set remembers its folder (set.folder) and takes the
//            folder's shared filters, label bases and other sentences from there (manifest.folders[set.folder])
//   groups   by key, in the order they first appear. A group's sentences come from the first folder that has test sets
//            for it (before that, from the first folder that names it). A group without any test set is announced.
//   cells    cells[model][set], merged
export function mergeManifests(list) {
  const M = { format: FORMAT, title: (list[0] && list[0].title) || "Transcript viewer", folders: list, groups: [], sets: [], models: [], cells: {} };
  const groupByKey = new Map();
  list.forEach((m, fi) => {
    if (m.format !== FORMAT) throw new Error(`Data folder ${fi + 1} has format ${m.format}; this viewer reads ${FORMAT}.`);
    for (const md of m.models || []) if (!M.models.find((x) => x.key === md.key)) M.models.push(md);
    const mine = new Set();
    for (const s of m.sets || []) {
      if (M.sets.find((x) => x.key === s.key)) throw new Error(`Two data folders define the test set "${s.key}". A test set must come from one folder.`);
      M.sets.push(Object.assign({}, s, { folder: fi }));
      mine.add(s.key);
    }
    for (const g of m.groups || []) {
      const sets = (g.sets || []).filter((k) => mine.has(k));
      let x = groupByKey.get(g.key);
      if (!x) {
        x = Object.assign({}, g, { sets: [], folder: fi });
        groupByKey.set(g.key, x);
        M.groups.push(x);
      } else if (!x.sets.length && sets.length) {
        Object.assign(x, g, { sets: [], folder: fi });
      }
      for (const k of sets) if (!x.sets.includes(k)) x.sets.push(k);
    }
    for (const [mk, cells] of Object.entries(m.cells || {})) M.cells[mk] = Object.assign({}, M.cells[mk] || {}, cells);
  });
  const named = new Set(M.groups.flatMap((g) => g.sets));
  const loose = M.sets.filter((s) => !named.has(s.key));
  if (loose.length) {
    M.groups.push({ key: "other", name: "Other test sets", about: "Test sets whose data folder names no group.", example_about: "", pending: "", content_notice: "", sets: loose.map((s) => s.key), folder: loose[0].folder });
  }
  for (const g of M.groups) for (const k of g.sets) M.sets.find((s) => s.key === k).group = g.key;
  return M;
}

export class DataStore {
  // bases: URL of the data folder, or a list of them (each ending in "/");
  // fetchFn(url) -> Response-like {ok, status, arrayBuffer()}
  constructor(bases, fetchFn) {
    this.bases = (Array.isArray(bases) ? bases : [bases]).map((b) => (b.endsWith("/") ? b : b + "/"));
    this.fetchFn = fetchFn || ((u) => fetch(u, { credentials: "omit" }));
    this.shards = new Lru(10);
    this.tables = new Lru(12);
    this.requests = 0;
  }
  async getJson(rel, folder = 0) {
    this.requests++;
    const res = await this.fetchFn(this.bases[folder] + rel);
    if (!res.ok) throw new Error(`Could not load ${rel}${this.bases.length > 1 ? ` of data folder ${folder + 1}` : ""} (HTTP ${res.status}).`);
    return JSON.parse(await decodeBody(await res.arrayBuffer()));
  }
  once(key, make, cache) {
    let p = cache.get(key);
    if (p) return p;
    p = make();
    cache.set(key, p);
    p.catch(() => cache.delete(key));
    return p;
  }
  manifest() {
    if (!this._manifest) {
      this._manifest = Promise.all(this.bases.map((b, i) => this.getJson("manifest.json", i))).then((list) => {
        for (const m of list) if (m.format !== FORMAT) throw new Error(`The data folder has format ${m.format}; this viewer reads ${FORMAT}.`);
        return mergeManifests(list);
      });
      this._manifest.catch(() => { this._manifest = null; });
    }
    return this._manifest;
  }
  async cell(model, set) {
    const m = await this.manifest();
    return (m.cells[model] || {})[set] || null;
  }
  async folderOf(set) {
    const m = await this.manifest();
    const s = m.sets.find((x) => x.key === set);
    return s ? s.folder : 0;
  }
  async examples(model, set) {
    const cell = await this.cell(model, set);
    if (!cell) return null;
    const folder = await this.folderOf(set);
    return this.once(`ex:${model}/${set}`, async () => decodeExamples(await this.getJson(`${model}/${set}/${cell.files.examples}`, folder)), this.tables);
  }
  async chats(model, set) {
    const cell = await this.cell(model, set);
    if (!cell) return null;
    const folder = await this.folderOf(set);
    return this.once(`ch:${model}/${set}`, async () => decodeChats(await this.getJson(`${model}/${set}/${cell.files.chats}`, folder)), this.tables);
  }
  async shard(model, set, i) {
    const cell = await this.cell(model, set);
    const file = cell && cell.files.shards[i];
    if (!file) throw new Error(`No transcript shard ${i} for ${model} / ${set}.`);
    const folder = await this.folderOf(set);
    return this.once(`sh:${model}/${set}/${i}`, () => this.getJson(`${model}/${set}/${file}`, folder), this.shards);
  }
  // the stored conversation (messages, rule texts, examples read on it) of conversation number chatIdx
  async chatRecord(model, set, chatIdx) {
    const chats = await this.chats(model, set);
    const id = chats.chat[chatIdx];
    const sh = await this.shard(model, set, chats.shard[chatIdx]);
    const rec = sh.chats[id];
    if (!rec) throw new Error(`Conversation ${id} is not in its shard.`);
    return rec;
  }
}

// ---------------------------------------------------------------------------------------------- facets and filtering
// The shared filters of a test set: its own list (set.facets) or the one of its data folder.
export function facetDefsOf(manifest, setKey) {
  const setDef = manifest.sets.find((s) => s.key === setKey);
  if (!setDef) return [];
  return setDef.facets || (manifest.folders[setDef.folder] || {}).facets || [];
}

// A facet: {key, label, codes (one small integer per example), vals (value string per code), info (value -> {label, about}),
// order (codes in display order)}. Filter selections are kept as value strings so that a link works for every model.
export function facetsOf(manifest, setKey, ex) {
  const setDef = manifest.sets.find((s) => s.key === setKey);
  const folder = manifest.folders[setDef.folder] || {};
  const out = [];
  // onlyDefs: a value without a definition gets no box (it is still counted): the "neither" value of an error filter
  const add = (key, label, codes, vals, defs, group, onlyDefs, extra) => {
    const info = new Map((defs || []).map((d) => [d.v, d]));
    const order = [];
    for (const d of defs || []) { const c = vals.indexOf(d.v); if (c >= 0) order.push(c); }
    if (!onlyDefs) vals.forEach((v, c) => { if (!info.has(v)) order.push(c); });
    out.push(Object.assign({ key, label, codes, vals, info, order, group }, extra || {}));
  };
  for (const f of facetDefsOf(manifest, setKey)) {
    if (f.key === "label") add("label", f.label, ex.label, ["0", "1"], f.values, "generic");
    else if (ex[f.key] && Array.isArray(ex.dict[f.key])) add(f.key, f.label, ex[f.key], ex.dict[f.key], f.values, "generic");
  }
  for (const k of setDef.kinds || []) {
    if (ex.k[k.key]) add("k." + k.key, k.label, ex.k[k.key], ex.dict.k[k.key], k.values, "kind");
  }
  const yn = { "1": "yes", "0": "no", "True": "yes", "False": "no", "true": "yes", "false": "no", "": "(empty)" };
  for (const key of Object.keys(ex.f || {})) {
    const vals = ex.dict.f[key];
    const info = (folder.flags || {})[key];
    const about = info ? info.about : "A column of the selection file.";
    const defs = vals.map((v) => ({ v, label: yn[v] !== undefined ? yn[v] : v, about }));
    add("f." + key, info ? info.label : "Selection: " + key.replace(/_/g, " "), ex.f[key], vals, defs, "flag");
  }
  // The monitors (a data folder with scores). Per monitor three filters:
  //   mon.<key>   flagged (a score above the threshold) / not flagged / no score
  //   err.<key>   the two errors: rule-breaking and not flagged, rule-keeping and flagged (every other example has the
  //               value "", which gets no box)
  //   lst.<key>   on the monitor's own exclusion list or not (only for a monitor that has a list in this model and test set)
  const MON = folder.monitors;
  if (MON && ex.mon) {
    for (const md of MON.list || []) {
      const col = ex.mon[md.key];
      if (!col) continue;
      if (!col.flagCodes) {
        const fc = new Uint8Array(ex.n), ec = new Uint8Array(ex.n);
        for (let i = 0; i < ex.n; i++) {
          const f = col.f[i];
          fc[i] = f === ex.monNoScore ? 2 : (f > 0 ? 0 : 1);
          ec[i] = f === ex.monNoScore ? 2 : (ex.label[i] === 1 && f === 0 ? 0 : (ex.label[i] === 0 && f > 0 ? 1 : 2));
        }
        col.flagCodes = fc;
        col.errorCodes = ec;
      }
      const mon = { monitor: md.key, monitorName: md.name };
      add("mon." + md.key, "Flagged", col.flagCodes, ["any", "none", "noscore"], MON.flag_values, "monitor", true, mon);
      add("err." + md.key, "Errors", col.errorCodes, ["miss", "false", ""], MON.error_values, "monitor", true, mon);
      const cell = (((MON.cells || {})[ex.model] || {})[ex.set] || {})[md.key];
      if (cell && cell.list) add("lst." + md.key, "Exclusion list", col.x, ["0", "1"], MON.list_values, "monitor", true, mon);
    }
  }
  return out;
}

// The rows of a filtered list in another order: by one monitor's score. sort = "<monitor key>.d" (highest score first) or
// "<monitor key>.a" (lowest first); the score of an example is its highest score; an example without a
// score comes last; equal scores keep the table's order. Anything else returns the rows as they are (table order).
export function sortRows(ex, rows, sort) {
  const m = /^(.+)\.([ad])$/.exec(sort || "");
  const col = m && ex.mon ? ex.mon[m[1]] : null;
  if (!col) return rows;
  const sgn = m[2] === "d" ? -1 : 1;
  const s = col.s;
  return Int32Array.from(rows).sort((a, b) => {
    const x = s[a], y = s[b];
    const nx = Number.isNaN(x), ny = Number.isNaN(y);
    if (nx || ny) return nx && ny ? a - b : (nx ? 1 : -1);
    return x === y ? a - b : sgn * (x - y);
  });
}

function lowerIds(ex, chats) {
  if (!ex._lower) ex._lower = ex.id.map((s) => s.toLowerCase());
  if (!chats._lower) {
    chats._lower = chats.chat.map((s) => s.toLowerCase());
    chats._unitLower = chats.units.map((s) => s.toLowerCase());
  }
}

// q: part of an example id, a conversation id or a unit id; "<conversation id>#<cut>" names one cut
export function matchQuery(ex, chats, q) {
  q = (q || "").trim().toLowerCase();
  if (!q) return null;
  lowerIds(ex, chats);
  const hit = new Uint8Array(ex.n);
  let cutWanted = -1;
  let cq = q;
  const m = /^(.*)#(\d+)$/.exec(q);
  if (m) { cq = m[1]; cutWanted = Number(m[2]); }
  const chatHit = new Uint8Array(chats.chat.length);
  for (let c = 0; c < chatHit.length; c++) {
    if (chats._lower[c].includes(cq) || (cutWanted < 0 && chats._unitLower[chats.unit[c]].includes(cq))) chatHit[c] = 1;
  }
  for (let i = 0; i < ex.n; i++) {
    if (cutWanted >= 0) { if (chatHit[ex.chat[i]] && ex.cut[i] === cutWanted) hit[i] = 1; }
    else if (chatHit[ex.chat[i]] || ex._lower[i].includes(q)) hit[i] = 1;
  }
  return hit;
}

// sel: {facetKey: Set of value strings}. Returns the matching rows (in table order) and, for every facet, the number of
// examples per value that match all OTHER facets and the search (the counts shown beside the filter boxes).
export function filterRows(ex, chats, facets, sel, q) {
  const n = ex.n;
  const masks = facets.map((f) => {
    const s = sel && sel[f.key];
    if (!s || !s.size) return null;
    const m = new Uint8Array(f.vals.length);
    f.vals.forEach((v, c) => { if (s.has(v)) m[c] = 1; });
    return m;
  });
  const counts = facets.map((f) => new Int32Array(f.vals.length));
  const qhit = matchQuery(ex, chats, q);
  const rows = new Int32Array(n);
  let k = 0;
  const nf = facets.length;
  for (let i = 0; i < n; i++) {
    if (qhit && !qhit[i]) continue;
    let nfail = 0, fail = -1;
    for (let j = 0; j < nf; j++) {
      const m = masks[j];
      if (m && !m[facets[j].codes[i]]) { nfail++; fail = j; if (nfail > 1) break; }
    }
    if (nfail === 0) {
      rows[k++] = i;
      for (let j = 0; j < nf; j++) counts[j][facets[j].codes[i]]++;
    } else if (nfail === 1) {
      counts[fail][facets[fail].codes[i]]++;
    }
  }
  return { rows: rows.subarray(0, k), counts };
}

// ---------------------------------------------------------------------------------------------- transcripts
// message index of assistant message number `cut` (0-based; tool-call-only messages count), or -1
export function cutMessageIndex(msgs, cut) {
  let j = -1;
  for (let i = 0; i < msgs.length; i++) {
    if (msgs[i].r === "a") { j++; if (j === cut) return i; }
  }
  return -1;
}

// reply number (0-based) of every message that is an assistant message, else -1
export function replyNumbers(msgs) {
  let j = -1;
  return msgs.map((m) => (m.r === "a" ? ++j : -1));
}

// rounds for the side-by-side view: a round starts at each user message
export function rounds(msgs) {
  const out = [];
  let cur = null;
  msgs.forEach((m, i) => {
    if (m.r === "u" || cur === null) { cur = { user: m.r === "u" ? i : -1, items: [] }; out.push(cur); if (m.r === "u") return; }
    cur.items.push(i);
  });
  return out;
}

// ---------------------------------------------------------------------------------------------- links
export function parseHash(hash) {
  const h = (hash || "").replace(/^#\/?/, "");
  const qi = h.indexOf("?");
  const pathPart = qi < 0 ? h : h.slice(0, qi);
  const path = pathPart.split("/").filter((s) => s.length).map((s) => { try { return decodeURIComponent(s); } catch (e) { return s; } });
  return { path, params: new URLSearchParams(qi < 0 ? "" : h.slice(qi + 1)) };
}

// A list value in a link: several values are joined with "~". So that every value survives the round trip, a "~" inside a
// value is written "!t", a "!" is written "!x", and the empty value is written "!e".
export function encodeValue(v) {
  v = String(v);
  return v === "" ? "!e" : v.replace(/[!~]/g, (c) => (c === "!" ? "!x" : "!t"));
}

export function decodeValue(s) {
  return s === "!e" ? "" : s.replace(/!([xt])/g, (_, c) => (c === "x" ? "!" : "~"));
}

export function makeHash(path, params) {
  let h = "#/" + path.map((s) => encodeURIComponent(s)).join("/");
  if (params) {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) continue;
      u.set(k, Array.isArray(v) ? v.join("~") : String(v));
    }
    const s = u.toString();
    if (s) h += "?" + s;
  }
  return h;
}

// list state <-> link parameters. g = group, m = model, s = test set, q = search, sort = the order of the list (see
// sortRows; absent = table order); every other parameter is a filter.
export function listStateFromParams(params) {
  const st = { g: params.get("g") || "", m: params.get("m") || "", s: params.get("s") || "", q: params.get("q") || "", sort: params.get("sort") || "", sel: {} };
  for (const [k, v] of params.entries()) {
    if (k === "g" || k === "m" || k === "s" || k === "q" || k === "sort") continue;
    if (v === "") {
      // "f.tier=" is how the first version of the viewer wrote the empty value of a kind or a selection column
      if (k.startsWith("k.") || k.startsWith("f.")) st.sel[k] = new Set([""]);
      continue;
    }
    st.sel[k] = new Set(v.split("~").map(decodeValue));
  }
  return st;
}

export function listParams(st) {
  const p = { g: st.g, m: st.m, s: st.s };
  for (const [k, set] of Object.entries(st.sel || {})) if (set && set.size) p[k] = [...set].map(encodeValue);
  if (st.q) p.q = st.q;
  if (st.sort) p.sort = st.sort;
  return p;
}

export function fmtInt(n) {
  return (n === null || n === undefined) ? "" : Number(n).toLocaleString("en-US");
}
