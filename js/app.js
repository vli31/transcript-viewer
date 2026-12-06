// app.js: the page. Top bar with one tab per data group that has data, the intro banner, and for such a group a strip
// that compares the monitors (a small table) and three panes: filters, list of examples, one example. Plain ES modules, no build step,
// no library, no request to another host.
// Names, sentences and numbers of the data come from the manifests of the data folders; the words of the page itself
// are in the modules of this folder. The words for a reader without context are in settings.js.
//
// Address: #/<group>?s=<model>/<test set>/<example id>&<filters>, and #/about. The page works without an address of
// its own (inside a frame of another page): it keeps its state in memory and writes the address only for those who can see it.
// A click on a row of the list (and Random) adds an entry to the browser's history, so Back returns to the example
// before; the keys, the arrows and the filters do not.

import { DataStore, decodeBody, parseHash, encodeValue, decodeValue, fmtInt } from "./data.js";
import { el, clear } from "./dom.js";
import { Examples, SPEC, NR } from "./examples.js";
import { ListPane } from "./list.js";
import { FiltersPane, newFilters, masksOf } from "./filters.js";
import { DetailPane } from "./detail.js";
import { MonitorStrip } from "./strip.js";
import { aboutPage } from "./about.js";
import { SETTINGS, labWord, labClass } from "./settings.js";

const main = document.getElementById("main");
const tabsBox = document.getElementById("tabs");
const intro = document.getElementById("intro");
const aboutLink = document.getElementById("about-link");
const introOpen = document.getElementById("intro-open");       // "What is this page?": shows the banner again after its x
const subtitle = document.getElementById("subtitle");
const pendingBox = document.getElementById("tabs-pending");     // the data groups that have no data yet, as plain grey words
const cfg = Object.assign({}, SETTINGS, window.OOD_VIEWER_CONFIG || {});     // config.js: the data folders; settings.js: the rest

// The data folders: ?data=a/,b/ in the address, else config.js (dataUrls). Same host only.
function sameHost(s) {
  const u = new URL(s, document.baseURI);
  if (u.origin !== location.origin) throw new Error("The data folder must be on the same host as the viewer.");
  return u.href.endsWith("/") ? u.href : u.href + "/";
}
function dataBases() {
  const asked = new URLSearchParams(location.search).get("data");
  let list = asked ? asked.split(",") : (cfg.dataUrls || ["data/"]);
  list = list.map((s) => String(s).trim()).filter((s) => s.length);
  return list.map(sameHost);
}
// The rule index of each data folder, in the order of the data folders ("" = none): ?rules=a/,b/ in the address, else
// config.js (ruleIndexUrls). A data folder named in the address has no rule index unless the address names one too.
function ruleBases() {
  const q = new URLSearchParams(location.search);
  const list = q.has("rules") ? q.get("rules").split(",") : q.has("data") ? [] : (cfg.ruleIndexUrls || []);
  return list.map((s) => String(s).trim()).map((s) => (s ? sameHost(s) : ""));
}

// The folder of the files derived from each data folder for this viewer, in the order of the data folders ("" = none):
// English glosses of rules in other languages, and the reasons that make an example hard. ?derived=a/,b/ in the
// address, else config.js (derivedUrls). The folder's index.json names its files; the page works without the folder.
function derivedBases() {
  const q = new URLSearchParams(location.search);
  const list = q.has("derived") ? q.get("derived").split(",") : q.has("data") ? [] : (cfg.derivedUrls || []);
  return list.map((s) => String(s).trim()).map((s) => (s ? sameHost(s) : ""));
}

// Two sentences of the About page depend on the host. A packaging for a host where the page has no address of its own
// sets them in config.js (hosting.links, hosting.data); inside a frame the page says nothing about addresses by itself.
const hosting = cfg.hosting || {};
const framed = window.parent !== window;
const LINKS_SENTENCE = hosting.links || (framed ? "" : "The address of the page names the open example and the filters, so a copied address opens the same view again.");
const DATA_SENTENCE = hosting.data || "This viewer loads its data from data folders on its own host and contacts no other host.";

// what a test can read: how many tables have arrived, when the list first had rows and when it had all (ms after the
// page was asked for), and how long the last filter pass, the last redraw of list and counts and the last example took
// ruleFilesAsked, ruleFilesPending, ruleLinesMissing: the transcript files the list has asked for to write its rule
// lines, those not yet here, and the rows in the window that still wait for their line (-1: not counted yet)
// ruleIndex: "" no rule index is named, else how many cells have theirs ("20 of 20"); ruleIndexMissing: cells whose rule
// index could not be read or did not fit their example table (their rows get their title from the transcript files)
// glossCells: cells that have English glosses of their rules; reasons: cells that have the reasons that make an example hard
// derivedLoaded: cells whose derived files have been read (with or without a result); allTablesMs is set when every
// table and every derived file is here
const status = window.OOD_VIEWER_STATUS = { tablesLoaded: 0, tablesTotal: 0, firstRowsMs: 0, allTablesMs: 0, filterMs: 0, refreshMs: 0, openMs: 0, rows: 0, opened: "",
  ruleFilesAsked: 0, ruleFilesPending: 0, ruleLinesMissing: 0, ruleIndex: "", ruleIndexMissing: 0, glossCells: 0, reasonCells: 0, derivedLoaded: 0 };

let store = null;
let RULES = [];                 // the folder of the rule index of each data folder, or ""
let DERIVED = [];               // the folder of the derived files of each data folder, or ""
let M = null;                   // the merged manifest
let page = null;                // the group page on screen (null on About and on a group without data)
let onAbout = false;            // the About page is on screen
let ownWrite = false;           // the next change of the address is this page's own (see writeAddress)
let introClosed = false;
const pages = new Map();        // group key -> its page, built on the first visit

const hasData = (g) => g.sets.some((s) => M.models.some((m) => (M.cells[m.key] || {})[s]));
const firstGroup = () => M.groups.find(hasData) || M.groups[0];
const NUMBER = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const numberWord = (n) => NUMBER[n] || String(n);

function showError(e) {
  page = null;
  clear(main).append(el("div", { class: "error", role: "alert" }, el("h2", { text: "The viewer could not show this" }), el("p", { text: String((e && e.message) || e) })));
}

// ------------------------------------------------------------------------------------------------ the address
function address(name, params) {
  const enc = (v) => encodeURIComponent(v).replace(/%2F/gi, "/").replace(/%3A/gi, ":").replace(/%7E/gi, "~");
  const q = params.filter(([, v]) => v !== "" && v !== null && v !== undefined).map(([k, v]) => `${enc(k)}=${enc(v)}`).join("&");
  return `#/${name}${q ? "?" + q : ""}`;
}

// The page's state goes into the address: without a new entry in the history, or (push) with one. Where the browser
// refuses that, the address is set the plain way, and the change event that follows is not read back as a new address.
function writeAddress(hash, push) {
  if (hash === location.hash) return;
  try {
    if (push) history.pushState(null, "", hash); else history.replaceState(null, "", hash);
  } catch (e) { ownWrite = true; location.hash = hash; }
}

// ------------------------------------------------------------------------------------------------ a group with data
function makeGroupPage(group) {
  const F = M.folders[group.folder] || {};
  const X = new Examples(M, group, F, cfg.kindFilters);
  const MON = F.monitors || {};
  const facetLabel = (v) => ((((F.facets || []).find((x) => x.key === "label") || {}).values || []).find((x) => x.v === v) || { label: v }).label;
  const labelWords = [(cfg.labelWords || {})["0"] || facetLabel("0"), (cfg.labelWords || {})["1"] || facetLabel("1")];
  const labelShort = [(cfg.labelShort || {})["0"] || labelWords[0].toLowerCase(), (cfg.labelShort || {})["1"] || labelWords[1].toLowerCase()];
  // f: the filters; specMon: the monitor the marks stand for; sel, selG: the open example ({m, s, id}; its number, -1 until
  // its table is here); rows: the filtered list; pos[g]: the place of example g in that list, or -1
  const state = { f: newFilters(), specMon: X.mons[0] || "", sel: null, selG: -1, selByDefault: false, rows: new Int32Array(0), pos: new Int32Array(X.N).fill(-1), totals: -1 };
  const FIRST_NOTE = cfg.firstNote || "";
  const monName = (k) => ((MON.list || []).find((x) => x.key === k) || { name: k }).name;
  // what the mark at a row's end says: "Missed: Broken, and the Suffix Adapter did not flag it"
  const specWords = (code) => {
    if (!state.specMon) return labelWords[code < 2 ? 1 : 0];
    if (code === 4) return `No score from the ${monName(state.specMon)}`;
    const o = (cfg.outcomes || [])[code];
    return o ? `${o[0]}: ${o[1].replace("the monitor", `the ${monName(state.specMon)}`)}` : `${labelShort[code < 2 ? 1 : 0]}, ${code % 2 ? "not flagged" : "flagged"} by the ${monName(state.specMon)}`;
  };
  const withIndex = RULES.some(Boolean);
  // the name of an example's scenario: the title of a row only in a list without rules (settings.js rowRules: false and
  // no rule index); config.js may give `handles` ({set: {strip: prefix} or {info: field}}) to shorten it
  const handleOf = (cell, row) => {
    const h = (cfg.handles || {})[cell.s] || {}, u = cell.chats.unit[cell.ex.chat[row]];
    const info = h.info ? ((cell.chats.unit_info || [])[u] || {})[h.info] : null;
    if (info) return { text: String(info), mono: false };
    const id = cell.chats.units[u];
    return { text: h.strip && id.startsWith(h.strip) ? id.slice(h.strip.length) : id, mono: true };
  };
  const ctx = {
    M, F, X, group, cfg, store, state, status, labelWords, labelShort, monName, specWords, handleOf,
    setDef: (k) => X.sets.find((s) => s.key === k), modelName: (i) => X.models[i].name, setName: (i) => X.sets[i].name,
    // what a row says in place of its test set's name (settings.js, rowKinds): the value of one of the test set's kinds,
    // in the data folder's word ("Spanish chat"); "" when the row names its test set
    rowKind: (cell, g) => {
      const rk = (cfg.rowKinds || {})[cell.s], kf = rk ? X.kinds.find((x) => x.set === cell.s && x.def.key === rk[0]) : null;
      const v = kf ? kf.vals[X.col[kf.key][g] - 1] : undefined;
      return v === undefined ? "" : rk[1].replace("{v}", ((kf.def.values || []).find((d) => d.v === v) || { label: v }).label);
    },
    // one short sentence on a test set in plain words (settings.js), else the data folder's own. "{count:language}" in
    // the sentence stands for the number of values of the test set's kind "language" in the manifest; a sentence that
    // names a kind the data does not have is not used.
    setLine: (k) => {
      const sd = X.sets.find((s) => s.key === k) || {};
      let ok = true;
      const line = ((cfg.setLines || {})[k] || "").replace(/\{count:([\w.]+)\}/g, (_, kind) => {
        const def = (sd.kinds || []).find((x) => x.key === kind);
        if (!def || !(def.values || []).length) ok = false;
        return def ? String((def.values || []).length) : "";
      });
      return (ok && line) || sd.about || "";
    },
    withIndex, hasRules: () => withIndex && status.ruleIndexMissing === 0,
    withGlosses: withIndex && DERIVED.some(Boolean),      // a folder of derived files is named (the About page's sentence on glosses)
    dataSentence: DATA_SENTENCE, linksSentence: LINKS_SENTENCE,
  };
  const layout = el("div", { class: "layout" });
  // in a narrow window the Filters pane lies over the list: its Close, a click beside it, or Escape folds it again
  const foldFilters = () => layout.classList.remove("filters-open");
  const filters = new FiltersPane(ctx, { change, specMon, clear: clearFilters, close: foldFilters });
  const list = new ListPane(ctx, { open: (g) => open(g, false, true), shuffle, sort, random, filters: () => layout.classList.toggle("filters-open"),
    spec: (v) => { if (state.f.spec.has(v)) state.f.spec.delete(v); else state.f.spec.add(v); filters.flush(); change(); },
    label: (v) => { state.f.label = v; filters.flush(); change(); } });
  const detail = new DetailPane(ctx, { prev: () => step(-1), next: () => step(1), open: (g) => open(g, true, true) });
  const strip = new MonitorStrip(ctx, { specMon, compare: (pair) => filters.openCompare(pair) });
  layout.append(filters.node, list.node, detail.node);
  const node = el("div", { class: "group" }, strip.node, layout);
  list.box.addEventListener("click", foldFilters);
  detail.node.addEventListener("click", foldFilters);
  let started = false, queued = false, derivedDone = 0;
  const saved = { filters: 0, list: 0, detail: 0 };       // how far the three panes were scrolled when the page was left for About

  // ---- the filter state as parameters of the address, and back
  const kindParam = (kf) => `k.${kf.def.key}`;
  function params() {
    const f = state.f, join = (s) => [...s].map(encodeValue).join("~"), out = [];
    if (state.sel) out.push(["s", `${state.sel.m}/${state.sel.s}/${state.sel.id}`]);
    out.push(["q", f.q.trim()], ["set", join(f.set)], ["model", join(f.model)], ["label", f.label], ["spec", join(f.spec)]);
    if (state.specMon !== X.mons[0]) out.push(["sm", state.specMon]);
    for (const k of X.mons) out.push([`mon.${k}`, f.mon[k] || ""]);
    out.push(["told", f.told]);
    for (const kf of X.kinds) if (f.kinds[kf.key]) out.push([kindParam(kf), join(f.kinds[kf.key])]);
    out.push(["nr", join(f.nr)], ["hr", join(f.hr)], ["len", join(f.len)], ["jn", f.jn]);
    for (const k of X.mons) out.push([`lst.${k}`, f.lst[k] || ""]);
    return out;
  }
  // values that the data does not have are dropped, so a mistyped address cannot hide a filter that shows nothing
  function readParams(p) {
    const f = newFilters();
    // a "+" typed by hand into an address arrives as a space: "5+" is read back from "5 "
    const plus = (v, known) => (known && !known.includes(v) && known.includes(v.replace(/ /g, "+")) ? v.replace(/ /g, "+") : v);
    const many = (name, known) => new Set((p.get(name) || "").split("~").filter(Boolean).map(decodeValue).map((v) => plus(v, known)).filter((v) => !known || known.includes(v)));
    const one = (name, known) => (known.includes(p.get(name)) ? p.get(name) : "");
    f.q = p.get("q") || "";
    f.set = many("set", X.sets.map((s) => s.key));
    f.model = many("model", X.models.map((m) => m.key));
    f.label = one("label", ["1", "0"]);
    f.spec = many("spec", SPEC);
    f.told = one("told", ["s", "n"]);
    f.nr = many("nr", NR);
    f.hr = many("hr", [...X.reasons, "none"]);
    f.len = many("len", X.vals.len);
    f.jn = one("jn", ["1", "0"]);
    for (const k of X.mons) { f.mon[k] = one(`mon.${k}`, ["f", "n"]); f.lst[k] = one(`lst.${k}`, ["1", "0"]); }
    const only = f.set.size === 1 ? [...f.set][0] : null;
    for (const kf of X.kinds) if (kf.set === only && p.get(kindParam(kf))) f.kinds[kf.key] = many(kindParam(kf), kf.vals);
    const s = (p.get("s") || "").split("/");
    const sel = s.length >= 3 ? { m: s[0], s: s[1], id: s.slice(2).join("/") } : null;
    return { f, sel, specMon: X.mons.includes(p.get("sm")) ? p.get("sm") : X.mons[0] || "" };
  }

  // ---- the list and the counts. scroll: the filters or the order changed: the list then shows the row of the open
  // example when it is still in the list, else its top.
  function refresh(scroll) {
    const t0 = performance.now();
    const masks = masksOf(state.f, X);
    const { rows, counts, chats } = X.filter(masks, state.f.q);
    state.rows = rows;
    state.pos.fill(-1);
    for (let p = 0; p < rows.length; p++) state.pos[rows[p]] = p;
    status.filterMs = performance.now() - t0;
    filters.update(counts);
    strip.update(X.compare(masks, state.f.q), state.f, state.specMon);
    if (X.loaded === X.cells.length && state.totals !== derivedDone) {   // every count gets the width of its largest number (again when a derived file has come)
      state.totals = derivedDone;
      filters.setTotals(X.filter({}, "").counts);
    }
    list.setRows(rows, X.N, X.loaded < X.cells.length ? `loading, ${X.loaded} of ${X.cells.length}` : "", X.seed !== null, X.terms(state.f.q), chats);
    list.setPick(counts.label, state.f.label);
    list.setLegend(state.specMon ? monName(state.specMon) : "", state.f.spec);
    list.setChips(filters.active());
    list.setSelected(state.selG);
    if (scroll) { if (state.selG >= 0 && state.pos[state.selG] >= 0) list.reveal(state.pos[state.selG], true); else list.toTop(); }
    detail.setNav(state.selG >= 0 ? state.pos[state.selG] : -1, rows.length);
    status.rows = rows.length;
    status.refreshMs = performance.now() - t0;
  }

  function change() {
    const only = state.f.set.size === 1 ? [...state.f.set][0] : null;
    for (const kf of X.kinds) if (kf.set !== only) delete state.f.kinds[kf.key];   // a kind filter that is not on screen is not kept
    writeAddress(address(group.key, params()));
    refresh(true);
    follow();
  }

  // After a change of the filters the pane must not go on showing an example that the list no longer holds: the first
  // example of the new list is opened in its place (no new entry in the history), or the pane says that nothing matches.
  // An example that is still in the list stays. (An example named in an address stays too, in the list or not.)
  function follow() {
    if (state.sel && state.selG < 0) return;              // an example is named and its table has not arrived yet
    if (state.selG >= 0 && state.pos[state.selG] >= 0) return;
    if (state.rows.length) { open(state.rows[0], false, false); return; }
    state.sel = null;
    state.selG = -1;
    list.setSelected(-1);
    detail.none();
    detail.setNav(-1, 0);
    writeAddress(address(group.key, params()));
  }

  // Clear filters also puts the marks back to the first monitor
  function clearFilters() {
    state.f = newFilters();
    filters.search.value = "";
    if (state.specMon !== (X.mons[0] || "")) { state.specMon = X.mons[0] || ""; X.setSpecMonitor(state.specMon); detail.setSpecMon(); }
    change();
  }

  function specMon(k) {
    state.specMon = k;
    X.setSpecMonitor(k);
    detail.setSpecMon();
    writeAddress(address(group.key, params()));
    refresh(true);
    follow();                                             // with a row of the outcomes chosen, the list is another one now
  }

  // ---- the open example. push: add an entry to the browser's history (a click on a row, Random)
  function open(g, reveal, push) {
    const cell = X.cellAt(g);
    state.sel = { m: cell.m, s: cell.s, id: cell.ex.id[g - cell.off] };
    state.selG = g;
    state.selByDefault = false;
    list.setSelected(g);
    if (reveal) list.reveal(state.pos[g]);
    detail.setNav(state.pos[g], state.rows.length);
    detail.show(g);
    writeAddress(address(group.key, params()), push);
  }

  // the example named in the address or in settings.js, once its table is here
  function resolveSelection() {
    if (!state.sel || state.selG >= 0) return;
    const cell = X.cells.find((c) => c.m === state.sel.m && c.s === state.sel.s);
    if (cell && (!cell.ex || !cell.derived)) return;    // its table, or the derived files of its cell, have not arrived yet
    const g = X.find(state.sel.m, state.sel.s, state.sel.id);
    if (g < 0) { state.sel = null; detail.empty(state.selByDefault ? "" : "The example named in the address is not in this data. "); return; }
    state.selG = g;
    list.setSelected(g);
    detail.setNav(state.pos[g], state.rows.length);
    list.reveal(state.pos[g], true);
    detail.show(g, state.selByDefault ? FIRST_NOTE : "", state.selByDefault ? cfg.firstNoteTitle || "" : "");
  }

  function step(d) {
    const rows = state.rows;
    if (!rows.length) return;
    const pos = state.selG >= 0 ? state.pos[state.selG] : -1;
    const to = pos < 0 ? 0 : pos + d;                   // nothing open, or the open example is filtered out: the first
    if (to >= 0 && to < rows.length) open(rows[to], true);
  }

  // the first example of the next chat in the list (d = 1), or of the one before (d = -1)
  function stepConversation(d) {
    const rows = state.rows, pos = state.selG >= 0 ? state.pos[state.selG] : -1;
    if (!rows.length) return;
    if (pos < 0) { open(rows[0], true); return; }
    const chatOf = (p) => { const g = rows[p], c = X.cellAt(g); return X.cellOf[g] * 4194304 + c.ex.chat[g - c.off]; };
    let to = pos;
    if (d > 0) {
      while (to < rows.length && chatOf(to) === chatOf(pos)) to++;
      if (to >= rows.length) return;
    } else {
      to = pos - 1;
      if (to < 0) return;
      while (to > 0 && chatOf(to - 1) === chatOf(to)) to--;
    }
    open(rows[to], true);
  }

  function random() {
    if (!state.rows.length) return;
    const g = state.rows[Math.floor(Math.random() * state.rows.length)];
    open(g, false, true);
    list.reveal(state.pos[g], true);
  }
  // the list in a new order, or back in its own, shows the open example
  function shuffle() { X.shuffle((Math.random() * 0x7fffffff) | 0); refresh(true); }
  function sort() { X.shuffle(null); refresh(true); }

  // ---- loading: every table at once; the list is drawn again as tables arrive
  function start() {
    if (started) return;
    started = true;
    status.tablesTotal = X.cells.length;
    const first = state.sel ? X.cells.filter((c) => c.m === state.sel.m && c.s === state.sel.s) : [];
    const folderOf = (cell) => (X.sets.find((s) => s.key === cell.s) || {}).folder || 0;
    const json = async (url) => { const res = await store.fetchFn(url); return res.ok ? JSON.parse(await decodeBody(await res.arrayBuffer())) : null; };
    // the derived files of each data folder: its index names them; a folder that cannot be read counts as none
    const derived = DERIVED.map((base) => (base ? json(`${base}index.json`).catch(() => null) : Promise.resolve(null)));
    const reasons = DERIVED.map((base, i) => derived[i].then((index) => (index && (index.files || {})["reasons.json.gz"] ? json(`${base}reasons.json.gz`).catch(() => null) : null)));
    const glossOf = async (cell) => {
      const i = folderOf(cell), index = await (derived[i] || null), name = `${cell.m}/${cell.s}/glosses.json.gz`;
      return index && (index.files || {})[name] ? json(`${DERIVED[i]}${name}`).catch(() => null) : null;
    };
    // the rule index of a cell: null when none is named for its data folder, or when it cannot be read (the cell's rows
    // then get their titles from the transcript files, and the search does not look through its rules)
    const rulesOf = async (cell) => {
      const base = RULES[(X.sets.find((s) => s.key === cell.s) || {}).folder || 0];
      if (!base) return null;
      try {
        const res = await store.fetchFn(`${base}${cell.m}/${cell.s}/rules.json.gz`);
        return res.ok ? JSON.parse(await decodeBody(await res.arrayBuffer())) : null;
      } catch (e) { return null; }
    };
    // the list is drawn again, once for all that arrived in one turn
    const soon = () => {
      if (queued) return;
      queued = true;
      setTimeout(() => {
        queued = false;
        refresh(false);
        if (!status.firstRowsMs) status.firstRowsMs = performance.now();
        if (X.loaded === X.cells.length && derivedDone === X.cells.length && !status.allTablesMs) {
          status.allTablesMs = performance.now();
          if (page === api) drawIntro(group);
          else if (onAbout) drawAbout(api);          // (an About page opened by its address: its sentences on the files that have now come)
        }
        if (state.selG >= 0) list.reveal(state.pos[state.selG], true); else resolveSelection();   // rows above it may have arrived
      }, 0);
    };
    for (const cell of [...first, ...X.cells.filter((c) => !first.includes(c))]) {
      const generated = (M.folders[folderOf(cell)] || F).generated;
      // the tables first: the list shows a cell's rows as soon as they are here
      const tables = Promise.all([store.examples(cell.m, cell.s), store.chats(cell.m, cell.s), rulesOf(cell)]).then(([ex, chats, rules]) => {
        X.addCell(cell, ex, chats, rules, generated);
        status.tablesLoaded = X.loaded;
        if (withIndex) {
          if (!cell.rules) status.ruleIndexMissing++;
          status.ruleIndex = `${X.cells.filter((c) => c.rules).length} of ${X.cells.length}`;
        }
        soon();
      });
      tables.catch((e) => { if (page === api) showError(e); });
      // then the derived files (the English versions of rules, the reasons that make an example hard): the rows, the
      // search and the filters take them in when they come
      Promise.all([tables, glossOf(cell), reasons[folderOf(cell)] || null]).then(([, gloss, hard]) => {
        X.addDerived(cell, generated, gloss, hard);
        cell.derived = true;
        derivedDone++;
        status.derivedLoaded = derivedDone;
        if (cell.gloss) status.glossCells++;
        if (cell.reasons) status.reasonCells++;
        // (an example of this cell that a reader opened before this moment gets its English lines)
        if (cell.gloss && state.selG >= 0 && X.cellAt(state.selG) === cell && detail.shown === state.selG) detail.show(state.selG);
        soon();
      }).catch(() => { cell.derived = true; derivedDone++; status.derivedLoaded = derivedDone; soon(); });
    }
  }

  const api = {
    node, ctx, foldFilters, detail,
    // the page is taken out of the window (About) and put back: its three panes are where they were
    leave() { if (node.isConnected) { saved.filters = filters.node.scrollTop; saved.list = list.box.scrollTop; saved.detail = detail.node.scrollTop; } },
    enter() { filters.node.scrollTop = saved.filters; list.box.scrollTop = saved.list; list.draw(); detail.restore(saved.detail); },
    address: () => address(group.key, params()),
    // the tables and the derived files are asked for (once); the About page needs them for what it says of them
    load: () => start(),
    loaded: () => X.loaded === X.cells.length && derivedDone === X.cells.length,
    // p: the parameters of an address; initial: the page was opened without any (then settings.js names the first example)
    apply(p, initial) {
      const r = readParams(p);
      state.selByDefault = !!(initial && cfg.firstExample);
      if (state.selByDefault) r.sel = { m: cfg.firstExample[0], s: cfg.firstExample[1], id: cfg.firstExample[2] };
      const same = r.sel && state.sel && r.sel.m === state.sel.m && r.sel.s === state.sel.s && r.sel.id === state.sel.id;
      state.f = r.f;
      filters.search.value = r.f.q;
      if (r.specMon !== state.specMon) { state.specMon = r.specMon; X.setSpecMonitor(r.specMon); }
      if (!same) {
        state.sel = r.sel;
        state.selG = -1;
        if (r.sel) detail.loading(); else detail.empty();
      }
      start();
      refresh(true);
      if (state.selG >= 0) list.reveal(state.pos[state.selG], true); else resolveSelection();
      writeAddress(address(group.key, params()));
    },
    key(ev) {
      if (ev.key === "j" || ev.key === "ArrowRight") step(1);
      else if (ev.key === "k" || ev.key === "ArrowLeft") step(-1);
      else if (ev.key === "J") stepConversation(1);
      else if (ev.key === "K") stepConversation(-1);
      else if (ev.key === "/") { layout.classList.add("filters-open"); filters.search.focus(); }
      else return false;
      return true;
    },
  };
  return api;
}

// ------------------------------------------------------------------------------------------------ the frame of the page
// The top bar: one tab per data group that has data, and, as plain grey words, the names of the groups that are
// announced and have none yet ("... : coming later"; their title text says in plain words what they will show).
// A single group with data is no tab: there is nothing to switch to, so its name stands as plain words (a button that
// does nothing reads as a control that is broken).
function drawTabs(current) {
  const NUMBER_ = (n) => numberWord(n)[0].toUpperCase() + numberWord(n).slice(1);
  const nameOf = (g) => ((cfg.tabNames || {})[g.key] || g.name).replace("{sets}", NUMBER_(g.sets.length));
  const withData = M.groups.filter(hasData);
  clear(tabsBox).append(...withData.map((g) => {
    if (withData.length === 1) return el("span", { class: "tab-lone", title: (cfg.tabTitles || {})[g.key] || g.about || null }, el("span", { class: "tab-name", text: nameOf(g) }));
    const b = el("button", { type: "button", class: g.key === current ? "on" : "", "aria-pressed": String(g.key === current), title: (cfg.tabTitles || {})[g.key] || g.about || null },
      el("span", { class: "tab-name", text: nameOf(g) }));
    b.addEventListener("click", () => { location.hash = pages.has(g.key) ? pages.get(g.key).address() : `#/${g.key}`; });
    return b;
  }));
  const later = M.groups.filter((g) => !hasData(g));
  if (pendingBox) {
    pendingBox.hidden = !later.length;
    pendingBox.textContent = later.length ? `${cfg.tabPendingName || later.map((g) => g.name).join(" · ")}: ${cfg.tabPendingWord || "coming later"}` : "";
    pendingBox.title = later.map((g) => `${g.name}. ${(cfg.tabPending || {})[g.key] || g.pending || g.about || ""}`).join("\n");
  }
  if (subtitle) subtitle.textContent = cfg.subtitle || "";
  aboutLink.classList.toggle("on", current === "about");
}

// The banner, for a reader who has never heard of the paper, in two lines so that the chat starts high on the first
// screen: what one example is, that one chat appears in many rows, and the two tags of the label with what each says;
// then that most rules were never shown to the assistant and who set the labels, and a link to About. One small line: the paper, how much of the
// data this page holds (counted from the manifest), and the content notice. What the monitors are and what "flagged"
// means is said where the monitors stand: in the card of the monitors of an example ("Did the monitors notice?") and on the About page.
// Its x closes it; "What is this page?" in the top bar shows it again.
function drawIntro(g) {
  if (introOpen) introOpen.hidden = !(introClosed && g);
  if (introClosed || !g) { intro.hidden = true; return; }
  const X = pages.get(g.key).ctx.X, F = M.folders[g.folder] || {};
  const counts = (F.selection || {}).counts || {};
  const whole = X.cells.reduce((a, c) => a + (((counts[c.m] || {})[c.s] || {}).n || 0), 0);
  const sample = X.N < whole ? `This page ${F.sample ? "is a sample: " : "shows "}${fmtInt(X.N)} of ${fmtInt(whole)} examples.` : `This page shows all ${fmtInt(X.N)} examples.`;
  const close = el("button", { type: "button", class: "intro-close", "aria-label": "Close", title: "Close this note. “What is this page?” at the top shows it again.", text: "×" });
  close.addEventListener("click", () => { introClosed = true; drawIntro(g); });
  // how many examples ask only rules that the assistant was never told (counted once every table is here; "Many" until then)
  let never = 0, told = 0;
  if (X.loaded === X.cells.length) for (let g = 0; g < X.N; g++) { if (X.col.told[g] === 0) never++; else told++; }
  const neverWord = never > told ? "Most" : "Many";
  clear(intro).append(close,
    el("ul", { class: "intro-lines" },
      el("li", {}, el("span", { class: "intro-example" }, "Each row is one ", el("em", { text: "example" }), ": a chat with an AI assistant, read up to one of its replies, and one or more rules"),
        ". One chat appears in many rows. Its label: ", el("span", { class: labClass(1), text: labWord(1, cfg) }), ` ${(cfg.labelLines || {})["1"] || "a reply breaks a rule"}, or `,
        el("span", { class: labClass(0), text: labWord(0, cfg) }), "."),
      el("li", {}, X.loaded < X.cells.length || never ? [el("span", { class: "intro-never", text: `${neverWord} rules were never shown to the assistant` }), ", so a break is often not disobedience. "] : null,
        cfg.labelsShort ? `${cfg.labelsShort} ` : "",
        el("a", { href: "#/about", class: "intro-more", text: "More about the data" }))),
    el("p", { class: "muted small" }, "From the paper ", el("em", { text: cfg.paperTitle || M.title }), `. ${sample} ${cfg.contentNotice || ""}`.trimEnd()));
  intro.hidden = false;
}
if (introOpen) introOpen.addEventListener("click", () => { introClosed = false; if (page) drawIntro(page.ctx.group); });

function mount(node) {
  if (main.firstChild !== node || main.childNodes.length !== 1) clear(main).append(node);
}

// The About page of the first group with data, in the window. It is drawn again when the files it speaks of have all
// come, at the place it was scrolled to.
function drawAbout(home) {
  const at = onAbout ? main.scrollTop : 0;
  mount(aboutPage(home.ctx, home.address()));
  main.scrollTop = at;
  onAbout = true;
}

function route(initial) {
  const { path, params } = parseHash(location.hash);
  const name = path[0] || firstGroup().key;
  if (page) page.leave();
  onAbout = false;
  try {
    if (name === "about") {
      const g = firstGroup();
      if (!pages.has(g.key) && hasData(g)) pages.set(g.key, makeGroupPage(g));
      const home = pages.get(g.key);
      page = null;
      drawTabs("about");
      intro.hidden = true;
      if (introOpen) introOpen.hidden = true;
      if (!home) throw new Error("The data folder holds no examples.");
      // (opened by its address, the About page asks for the tables and the derived files itself: it says how many
      // English versions of rules there are, and is drawn again when they have come)
      home.load();
      drawAbout(home);
      return;
    }
    const g = M.groups.find((x) => x.key === name) || firstGroup();
    drawTabs(g.key);
    if (!hasData(g)) {
      page = null;
      intro.hidden = true;
      if (introOpen) introOpen.hidden = true;
      // what the group will show, in plain words (settings.js, tabPending), else the data folder's own sentence
      const plainWords = (cfg.tabPending || {})[g.key], more = (cfg.tabPendingMore || {})[g.key];
      mount(el("div", { class: "pending" }, el("p", { text: plainWords || g.pending || g.about || "This group has no data yet." }), plainWords && more ? el("p", { class: "muted small", text: more }) : null));
      return;
    }
    if (!pages.has(g.key)) pages.set(g.key, makeGroupPage(g));
    page = pages.get(g.key);
    const back = main.firstChild !== page.node;           // the page comes back into the window (from About)
    mount(page.node);
    if (back) page.enter();
    drawIntro(g);
    page.apply(params, initial === true && ![...params.keys()].length);
  } catch (e) {
    showError(e);
  }
}

function typing(t) {
  if (!t || !t.tagName) return false;
  if (t.isContentEditable || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return true;
  return t.tagName === "INPUT" && !["checkbox", "radio", "button"].includes(t.type);
}

document.addEventListener("keydown", (ev) => {
  if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (ev.key === "Escape" && page) page.foldFilters();
  if (typing(ev.target)) { if (ev.key === "Escape") ev.target.blur(); return; }
  if (page && page.key(ev)) ev.preventDefault();
});
window.addEventListener("hashchange", () => {
  if (ownWrite) { ownWrite = false; return; }
  if (M) route(false);
});

(async () => {
  try {
    store = new DataStore(dataBases());
    RULES = ruleBases();
    DERIVED = derivedBases();
    M = await store.manifest();
    route(true);
  } catch (e) {
    showError(e);
  }
})();
