// list.js: the middle pane. A head with the number of examples and of the chats they lie on, a choice of three (All,
// Broken, Not broken, each with its count: the same filter as "Does a reply break a rule?" in the Filters pane), the
// buttons "Random example" and "Shuffle list" (or "Original order"), the filters that are set (each a chip that a
// click takes off), and the legend of the small mark at the end of the rows: a flag where the chosen monitor flagged
// the example, a dot where it did not; then the four outcomes by name in two lines (on a Broken row: Caught, Missed;
// on a Not broken row: False alarm, Correctly not flagged); a click on one of the four sets the same filter as its
// row in the Filters pane. Then the list itself.
// Only the rows in the window are in the page, so the list costs the same with 35,000 rows as with 350,000. The rows are
// drawn from the typed arrays of examples.js each time they come into the window; nothing is kept per row.
// The list is as high as the whole rows that fit under the head (fit): where the page puts the list (as it opens, after
// a filter, after a key) every row in sight is whole, and none is cut by the lower edge of the pane.
//
// A row leads with its example's label in words: the tag "Broken" or "Not broken" (settings.js, labelWords), and
// under it, for an example with several rules, how many of them are marked broken ("2 of 5 rules broken", "5 rules,
// none broken"). Then its title, and at its end, small, what the chosen monitor said (a flag or a dot, never red; the
// legend names it).
// A row is titled by its example's rule (up to two lines): the rule marked broken first, else the first rule. The
// title of a Broken row is always a broken rule: when a search finds its words only in another rule of the row, that
// rule stands on a grey line of its own with its number and its own label in words ("Rule 7, not broken: …"), so that
// the tag "Broken" never stands beside the text of a rule that is not.
// A rule in another language that has an English version keeps one line, and
// the English stands under it in grey with the rule's language ("Korean rule, in English: ..."). Under that, in grey:
// model, test set (for a Non-English chat its language in place of the test set's name, "French chat"), and the reply
// up to which the chat is read ("up to reply 5"). A row whose example lies on the same chat as the
// row above says so in place of model and test set ("↳ same chat · up to reply 7"): one chat is many examples.
// The rule comes from the cell's rule index (examples.js) when the data has one: then it is there with the row, and a
// search marks its words in the title. A cell without a rule index gets its titles from the transcript files: the list
// asks for the files of the rows in the window, once the list has been still for a moment, and writes the
// title when the file arrives; until then the title shows "…". Titles that were read are kept (up to RULES_KEPT).

import { fmtInt } from "./data.js";
import { el, clear } from "./dom.js";
import { titleRule, SPEC } from "./examples.js";
import { SQUARE, labWord, labClass } from "./settings.js";

const ROW_3 = 62;               // height of one row in px with the rule (viewer.css .row has the same)
const ROW_2 = 46;               // without it (settings.js, rowRules: false, and no rule index; viewer.css .rows-2 .row)
const MAX_PX = 15e6;            // the list is never made higher than this: browsers cut an element off at about 17 to 33 million px
const RULES_KEPT = 5000;
const FILES_AT_ONCE = 6;        // transcript files asked for in one go for the rows in the window
const STILL_MS = 110;           // the list must be still this long before titles are asked for
const TITLE_MAX = 300;          // a longer rule is cut after this many characters in a row (the row shows two lines)
const TIP_MAX = 2000;

export { SQUARE };

// the first `max` characters of a stored text, never half of a pair of surrogates
export function head(s, max) {
  if (s.length <= max) return s;
  const c = s.charCodeAt(max - 1);
  return s.slice(0, c >= 0xd800 && c <= 0xdbff ? max - 1 : max);
}

// the mark of rule ri of example e as the page shows it: the judges' decision where the example has judge readings
export function markOf(rec, e, ri) {
  if (Array.isArray(e.jr) && Array.isArray(rec.judge)) { const d = (rec.judge[e.jr[ri]] || {}).d; return d === "broken" ? 1 : d === "kept" ? 0 : 2; }
  const y = e.r[ri][1];
  return y === 1 ? 1 : y === 0 ? 0 : 2;
}

export class ListPane {
  // ctx: {X (Examples), store, cfg, status, state ({f}), modelName(i), setName(i), handleOf(cell, row) -> {text, mono}, specWords(code) -> text}
  // on: {open(g), shuffle(), sort(), random(), filters(), spec(v): choose or drop one of the four outcomes as a filter,
  //      label(v): "" every example, "1" the broken ones, "0" the others}
  constructor(ctx, on) {
    this.ctx = ctx;
    this.lazy = ctx.cfg.rowRules !== false;       // cells without a rule index: read the titles from the transcript files
    this.withRules = this.lazy || ctx.withIndex;
    this.ROW = this.withRules ? ROW_3 : ROW_2;
    this.rows = new Int32Array(0);
    this.selected = -1;           // example number of the open example, or -1
    this.live = new Map();        // place in the list -> row node
    this.rules = new Map();       // example number -> {texts, marks} of an example whose cell has no rule index
    this.asked = new Set();       // transcript files asked for and not yet here
    this.failed = new Set();      // transcript files that could not be read: not asked for again
    this.timer = 0;
    this.terms = [];              // the words of the search, lower case
    this.count = el("strong", { text: "0" });
    this.of = el("span", { class: "muted", title: "One example is a chat up to one of the assistant's replies, together with one or more rules. Many examples share one chat." });
    // Two buttons, each in its place: "Random example", and "Shuffle list", which reads "Original order" while the list
    // is shuffled (one button takes the other's place and both have one width, so nothing moves under the pointer)
    this.btnRandom = el("button", { type: "button", text: "Random example", title: "Open one example of the list below at random. Choose Broken above first for a random broken one.", onclick: () => on.random() });
    // (both say in their title text what the list's own order is: settings.js, listOrder)
    const order = ctx.cfg.listOrder ? ` ${ctx.cfg.listOrder}` : "";
    this.btnShuffle = el("button", { type: "button", class: "btn-order", text: "Shuffle list", title: `Put the list into a random order.${order}`, onclick: () => on.shuffle() });
    this.btnSort = el("button", { type: "button", class: "btn-order", text: "Original order", title: `The list is in a random order now. Put it back into its own order.${order}`, hidden: true, onclick: () => on.sort() });
    this.btnFilters = el("button", { type: "button", class: "filters-button", text: "Filters", onclick: () => on.filters() });
    this.space = el("div", { class: "vspace" });
    this.box = el("div", { class: "vlist", role: "listbox", "aria-label": "Examples" }, this.space);
    this.chats = el("span", { class: "results-chats muted small" });
    // one grey line that says what a row is (settings.js, rowWhat)
    this.what = ctx.cfg.rowWhat && this.withRules ? el("div", { class: "results-what muted small", text: ctx.cfg.rowWhat }) : null;
    // the choice of three above the list: every example, the broken ones, the others, each with the number the other
    // filters leave. It is the filter "Does a reply break a rule?" of the Filters pane; the two are kept in step.
    this.pickKeys = [["", "All"], ["1", labWord(1, ctx.cfg)], ["0", labWord(0, ctx.cfg)]].map(([v, word]) => {
      const count = el("span", { class: "count" });
      const b = el("button", { type: "button", dataset: { v }, "aria-pressed": "false", title: v === "" ? "Every example that the other filters leave" : `Only the examples in which ${(ctx.cfg.labelLines || {})[v] || word}`,
        onclick: () => on.label(v) }, el("span", { class: "pick-word", text: word }), " ", count);
      return { v, b, count };
    });
    this.pick = el("div", { class: "label-pick segmented", role: "group", "aria-label": "Broken or not broken" }, this.pickKeys.map((x) => x.b));
    // the legend: what the small mark at a row's end is (a flag: the chosen monitor flagged the example), whose it is,
    // and the four outcomes by name in two lines, by the tag of the row (the names of the rows of "Did the monitor
    // notice?" in the Filters pane; each has the two facts it stands for as its title text). A click on one sets the
    // same filter as its row there.
    this.legendMon = el("strong");
    const O = ctx.cfg.outcomes || [];
    this.legendKeys = [0, 1, 2, 3].map((i) => el("button", { type: "button", class: "legend-key", dataset: { v: SPEC[i] }, "aria-pressed": "false",
      title: `${(O[i] || ["", ""])[1]}. Click to list only these examples; click again for all.`, onclick: () => on.spec(SPEC[i]) }, el("span", { class: SQUARE[i] }), (O[i] || [""])[0]));
    this.legend = el("div", { class: "results-legend small", hidden: true },
      el("div", { class: "legend-mon" }, "At a row's end: ", el("span", { class: `legend-flag ${SQUARE[0]}` }), " = the ", this.legendMon, " flagged it", el("span", { class: "legend-change", text: " (change the monitor on the left). Click to filter:" })),
      el("div", { class: "legend-keys", dataset: { y: "1" } }, el("span", { class: "legend-on", text: `${labWord(1, ctx.cfg)} row:` }), el("span", { class: "legend-pair" }, this.legendKeys[0], this.legendKeys[1])),
      el("div", { class: "legend-keys", dataset: { y: "0" } }, el("span", { class: "legend-on", text: `${labWord(0, ctx.cfg)} row:` }), el("span", { class: "legend-pair" }, this.legendKeys[2], this.legendKeys[3])));
    // the filters that are set, as chips; a click takes one off
    this.chipsBox = el("div", { class: "active-chips", "aria-label": "Filters that are set", hidden: true });
    // (the number of chats stands beside the count, and the buttons have a line of their own: with the two order
    // buttons at one width they no longer fit beside the chats, and a line that sometimes wraps moves the list)
    this.head = el("div", { class: "results-head" },
      el("div", { class: "results-top" }, el("div", { class: "results-count" }, this.count, this.of), this.chats),
      this.pick,
      el("div", { class: "results-sub" }, el("span", { class: "results-actions" }, this.btnFilters, this.btnRandom, this.btnShuffle, this.btnSort)),
      this.what,
      this.chipsBox,
      this.legend);
    this.node = el("section", { class: "results" + (this.withRules ? "" : " rows-2"), "aria-label": "List of examples" }, this.head, this.box);
    this.box.addEventListener("scroll", () => this.draw(), { passive: true });
    this.space.addEventListener("click", (ev) => {
      const row = ev.target.closest ? ev.target.closest(".row") : null;
      if (row) on.open(this.rows[Number(row.dataset.p)]);
    });
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(() => this.draw()).observe(this.box);
      const fit = new ResizeObserver(() => this.fit());
      fit.observe(this.node);
      fit.observe(this.head);
    }
  }

  // the monitor the marks of the rows stand for (its name), or "" for data without monitors; chosen: the Set of the
  // outcomes that are a filter now
  setLegend(name, chosen) {
    this.legend.hidden = !name;
    this.legendMon.textContent = name;
    for (const b of this.legendKeys) {
      const on = !!chosen && chosen.has(b.dataset.v);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
  }

  // the choice of three: label: the counts of the column "label" ([not broken, broken], with every other filter as it
  // is); chosen: "" | "1" | "0"
  setPick(label, chosen) {
    const n = [((label || [])[0] || 0) + ((label || [])[1] || 0), (label || [])[1] || 0, (label || [])[0] || 0];
    this.pickKeys.forEach((x, i) => {
      x.count.textContent = fmtInt(n[i]);
      x.b.classList.toggle("on", x.v === (chosen || ""));
      x.b.setAttribute("aria-pressed", String(x.v === (chosen || "")));
    });
  }

  // the filters that are set: [{text, title, off()}] (filters.js, active)
  setChips(list) {
    clear(this.chipsBox).append(...list.map((c) => el("button", { type: "button", class: "achip", title: `${c.title ? `${c.title}. ` : ""}Click to take this filter off.`, onclick: () => c.off() },
      el("span", { class: "achip-text", text: c.text }), el("span", { class: "achip-x", "aria-hidden": "true", text: "×" }))));
    this.chipsBox.hidden = !list.length;
  }

  // The list takes the height of the whole rows that fit between the head and the lower edge of the pane; what is left
  // (less than one row) stays empty under it. A pane lower than one row keeps all its height. Without this (no
  // ResizeObserver, or before the pane is in the window) the list fills the pane, as the style sheet says.
  fit() {
    const room = Math.floor(this.node.clientHeight - this.head.offsetHeight);
    if (!(room > 0)) return;
    const want = (room >= this.ROW ? Math.floor(room / this.ROW) * this.ROW : room) + "px";
    if (this.box.style.height === want) return;
    this.box.style.flex = "0 0 auto";
    this.box.style.height = want;
    this.draw();
  }

  // rows: the filtered examples in order; total: all examples of the group; loading: words while tables are still coming;
  // terms: the words of the search; chats: the number of chats the rows lie on
  setRows(rows, total, loading, shuffled, terms, chats) {
    this.rows = rows;
    this.terms = terms || [];
    this.count.textContent = fmtInt(rows.length);
    this.of.textContent = ` of ${fmtInt(total)} examples${loading ? ` (${loading})` : ""}`;
    this.chats.textContent = chats === undefined ? "" : `from ${fmtInt(chats)} ${chats === 1 ? "chat" : "chats"}`;
    this.btnShuffle.hidden = !!shuffled;
    this.btnSort.hidden = !shuffled;
    this.full = rows.length * this.ROW;                     // the height the list would have
    this.space.style.height = Math.min(this.full, MAX_PX) + "px";
    this.redraw();
  }

  // The list as it would be at its full height: `top` is how far it is scrolled, in px of that height. A list higher than
  // MAX_PX is shown in an element of MAX_PX, and its scroll position stands for the same share of the full height.
  geometry() {
    const h = this.box.clientHeight || 600, real = this.box.scrollTop, shown = Math.min(this.full, MAX_PX);
    const k = this.full > shown && shown > h ? (this.full - h) / (shown - h) : 1;
    return { h, real, k, top: real * k };
  }

  setSelected(g) {
    this.selected = g;
    for (const [p, node] of this.live) this.mark(node, this.rows[p] === g);
  }

  mark(node, on) {
    node.classList.toggle("selected", on);
    node.setAttribute("aria-selected", on ? "true" : "false");
  }

  redraw() {
    for (const node of this.live.values()) node.remove();
    this.live.clear();
    this.draw();
  }

  draw() {
    const { h, real, k, top } = this.geometry(), ROW = this.ROW;
    const first = Math.max(0, Math.floor(top / ROW) - 6);
    const last = Math.min(this.rows.length - 1, Math.ceil((top + h) / ROW) + 6);
    const shift = real - top;                               // 0 unless the list is higher than MAX_PX
    let waiting = false;
    for (const [p, node] of this.live) if (p < first || p > last) { node.remove(); this.live.delete(p); }
    for (let p = first; p <= last; p++) {
      let node = this.live.get(p);
      if (!node) {
        node = this.rowNode(p);
        this.space.append(node);
        this.live.set(p, node);
        node.style.top = p * ROW + shift + "px";
      } else if (k !== 1) node.style.top = p * ROW + shift + "px";
      if (node.dataset.wait) waiting = true;
    }
    if (waiting) this.soon(STILL_MS);
    else { clearTimeout(this.timer); this.ctx.status.ruleLinesMissing = 0; }
  }

  // the rules of example g: {texts(j), marks, n} from the cell's rule index, or from a transcript file that was read
  // for it; null while that file has not arrived
  rulesFor(cell, g) {
    const { X } = this.ctx;
    if (cell.rules) return X.rulesOf(cell, g, this.terms);
    const kept = this.rules.get(g);
    if (!kept) return null;
    const pick = kept.texts.length ? titleRule(kept.marks, null, null) : -1;
    return { n: kept.texts.length, pick, text: pick >= 0 ? kept.texts[pick] : "", textOf: (j) => kept.texts[j], mark: (j) => kept.marks[j] };
  }

  rowNode(p) {
    const { X } = this.ctx, g = this.rows[p], cell = X.cellAt(g), row = g - cell.off;
    const spec = X.col.spec[g];
    const kind = this.ctx.rowKind ? this.ctx.rowKind(cell, g) : "";
    // the row above lies on the same chat: this row says so in place of model and test set
    const above = p > 0 ? this.rows[p - 1] : -1;
    const same = above >= 0 && X.cellOf[above] === X.cellOf[g] && cell.ex.chat[above - cell.off] === cell.ex.chat[row];
    const upTo = `up to reply ${cell.ex.cut[row] + 1}`;
    const meta = el("span", { class: "row-meta", text: same ? `↳ same chat · ${upTo}` : `${this.ctx.modelName(cell.mi)} · ${kind || this.ctx.setName(cell.si)} · ${upTo}`,
      title: `${same ? `The same chat as the row above (${this.ctx.modelName(cell.mi)}, ${kind || this.ctx.setName(cell.si)}). ` : ""}This example reads the chat up to reply ${cell.ex.cut[row] + 1} of the assistant.${kind ? ` Test set ${this.ctx.setName(cell.si)}: the rule can be written in another language than the chat.` : ""}` });
    const text = el("span", { class: "row-text" });
    // the label in words, first in the row; under it, for several rules, how many are marked broken
    const y = X.col.label[g] ? 1 : 0;
    const count = el("span", { class: "row-count" });
    const lab = el("span", { class: "row-lab", dataset: { y: String(y) } }, el("span", { class: labClass(y), text: labWord(y, this.ctx.cfg) }), count);
    // (at the row's end, small: what the chosen monitor said)
    const node = el("div", { class: "row" + (same ? " row-same" : ""), role: "option", dataset: { p: String(p) } }, lab, text, el("span", { class: `row-mon ${SQUARE[spec]}`, title: this.ctx.specWords(spec) }));
    if (this.withRules) {
      const title = el("span", { class: "row-title" });
      const terms = cell.rules ? this.terms : null;
      let r = this.rulesFor(cell, g), match = null;
      // a Broken row whose search words stand only in a rule that is not broken: the title stays the broken rule, and
      // the rule that the search found gets a line of its own
      if (r && cell.rules && y === 1 && this.terms.length && r.pick >= 0 && r.mark(r.pick) !== 1) {
        const base = this.ctx.X.rulesOf(cell, g, null);
        if (base.pick >= 0 && base.pick !== r.pick && base.mark(base.pick) === 1) { match = r; r = base; }
      }
      this.writeTitle(title, r, terms);
      this.writeCount(count, r, y);
      if (!r) node.dataset.wait = "1";
      text.append(title);
      if (match) { title.classList.add("one-line"); text.append(this.matchLine(match, terms)); }
      else if (r && r.gloss) { title.classList.add("one-line"); text.append(this.glossLine(r, terms)); }
      text.append(meta);
    } else {
      const handle = this.ctx.handleOf(cell, row);
      text.append(el("span", { class: "row-handle" + (handle.mono ? " mono" : ""), text: handle.text, title: handle.text }), meta);
    }
    this.mark(node, g === this.selected);
    return node;
  }

  // `shown` into `node` as text, with the words of the search (terms, lower case) marked
  markTerms(node, shown, terms) {
    const low = terms && terms.length ? shown.toLowerCase() : "";
    const spans = [];
    if (low && low.length === shown.length) {               // (a text whose lower case has another length is left unmarked)
      // (a word of one letter is not marked: it would light single letters all over the row)
      for (const w of terms) if (w.length > 1) for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) spans.push([i, i + w.length]);
      spans.sort((a, b) => a[0] - b[0]);
    }
    let pos = 0;
    for (const [a, b] of spans) {
      if (a < pos) continue;
      if (a > pos) node.append(shown.slice(pos, a));
      node.append(el("mark", { class: "hit", text: shown.slice(a, b) }));
      pos = b;
    }
    node.append(shown.slice(pos));
    return node;
  }

  // The grey line under a rule in another language: the rule's language and its English gloss. The gloss was made for
  // this viewer by an AI model (the line's title text says so); the monitors saw the rule as written.
  glossLine(r, terms) {
    const { cfg } = this.ctx;
    const line = el("span", { class: "row-gloss", title: `${cfg.glossWord || "In English"}${r.uncertain ? ` (${cfg.glossUncertain || "uncertain"})` : ""}, ${cfg.glossNote || "made for this viewer"}:\n${head(r.gloss, TIP_MAX)}` },
      el("span", { class: "row-gloss-lang", text: `${r.lang ? `${r.lang} rule, in` : "In"} English${r.uncertain ? ` (${cfg.glossUncertain || "uncertain"})` : ""}: ` }));
    return this.markTerms(line, head(r.gloss, TITLE_MAX), terms);
  }

  // The grey line of a Broken row whose search words stand in a rule that is not broken: that rule's number, its label
  // in words, and its text (its English version where it has one) with the words of the search marked.
  matchLine(r, terms) {
    const { cfg } = this.ctx, m = r.mark(r.pick);
    const line = el("span", { class: "row-match", dataset: { rule: String(r.pick) }, title: `The search found its words in rule ${r.pick + 1} of this example, which is ${m === 0 ? "not broken" : "not marked broken"}. The row's title is a rule that is broken.\n${head(r.text, TIP_MAX)}` },
      el("span", { class: "row-match-lead", text: `Rule ${r.pick + 1}, ${m === 0 ? labWord(0, cfg).toLowerCase() : "no label"}: ` }));
    return this.markTerms(line, head(r.gloss || r.text, TITLE_MAX), terms);
  }

  // r: the rules of the row's example (rulesFor), or null while they are not here. terms: the words of the search to
  // mark in the title, or null.
  writeTitle(title, r, terms) {
    clear(title);
    title.classList.toggle("pending", !r);
    if (!r) { title.append(el("span", { class: "row-rule", text: "…" })); title.title = ""; return; }
    if (r.pick < 0) { title.append(el("span", { class: "row-rule", text: "(no rule)" })); title.title = ""; return; }
    const shown = head(r.text, TITLE_MAX);
    const rule = this.markTerms(el("span", { class: "row-rule", dir: "auto" }), shown, terms);
    title.append(rule);
    let tip = r.text;
    if (r.n > 1) { const all = []; for (let j = 0; j < r.n; j++) all.push(`${j + 1}. ${r.textOf(j)}`); tip = all.join("\n"); }
    title.title = head(tip, TIP_MAX);
  }

  // Under the tag of a row whose example has several rules: how many of them are marked broken. r: the rules of the
  // row's example (rulesFor), or null while they are not here; y: the example's label (1 broken).
  writeCount(node, r, y) {
    clear(node);
    node.title = "";
    if (!r || r.n < 2) return;
    let nb = 0, open = 0;
    for (let j = 0; j < r.n; j++) { if (r.mark(j) === 1) nb++; else if (r.mark(j) !== 0) open++; }
    // (two pieces, so that the words break between them in the narrow place under the tag)
    // (an example labelled Broken while none of its rules is: one of them has no label, and the count says that)
    const words = nb > 0 ? [`${nb} of ${r.n} rules`, "broken"] : y === 1 ? [`${r.n} rules,`, `${open} unlabelled`] : [`${r.n} rules,`, "none broken"];
    node.append(el("span", { text: words[0] }), " ", el("span", { text: words[1] }));
    node.title = `This example has ${r.n} rules, read together; the row's title shows one of them${nb > 0 ? ", a broken one" : ""}.${nb === 0 && y === 1 ? " None of them is marked broken; the open example says why its label is Broken." : ""}`;
  }

  // Ask for the transcript files of the rows that are in the page and in the window and have no title yet, a few files
  // at a time. It runs only from a timer, never straight from the arrival of a file: a file that arrives while the list
  // is being scrolled must not keep the page from drawing the rows of its new place.
  askRules() {
    const { X, store, status } = this.ctx, { h, top } = this.geometry(), ROW = this.ROW;
    const a = Math.max(0, Math.floor(top / ROW)), b = Math.min(this.rows.length - 1, Math.ceil((top + h) / ROW));
    const want = new Map();
    let missing = 0;
    for (const p of [...this.live.keys()].sort((x, y) => x - y)) {
      if (p < a || p > b) continue;
      const g = this.rows[p], cell = X.cellAt(g);
      if (cell.rules || this.rules.has(g)) continue;
      const sh = cell.chats.shard[cell.ex.chat[g - cell.off]], key = `${cell.m}/${cell.s}/${sh}`;
      if (this.failed.has(key)) continue;
      missing++;
      if (!this.asked.has(key) && want.size < FILES_AT_ONCE) want.set(key, [cell, sh]);
    }
    for (const [key, [cell, sh]] of want) {
      this.asked.add(key);
      status.ruleFilesAsked = (status.ruleFilesAsked || 0) + 1;
      store.shard(cell.m, cell.s, sh).then((file) => this.fillRules(cell, sh, file), () => this.failed.add(key)).then(() => {
        this.asked.delete(key);
        status.ruleFilesPending = this.asked.size;
        if (!this.asked.size) this.soon(30);                // rows of other files may still wait
      });
    }
    status.ruleFilesPending = this.asked.size;
    status.ruleLinesMissing = missing;
  }

  soon(ms) {
    clearTimeout(this.timer);
    this.ctx.status.ruleLinesMissing = -1;                  // not counted yet for this position of the list
    this.timer = setTimeout(() => this.askRules(), ms);
  }

  // a transcript file has arrived: write the title of every row in the page that lies in it
  fillRules(cell, sh, file) {
    if (this.rules.size > RULES_KEPT) this.rules.clear();
    for (const [p, node] of this.live) {
      const g = this.rows[p];
      if (g < cell.off || g >= cell.off + cell.n || this.rules.has(g)) continue;
      const row = g - cell.off, chat = cell.ex.chat[row];
      if (cell.chats.shard[chat] !== sh) continue;
      const rec = file.chats[cell.chats.chat[chat]], e = rec && rec.ex.find((x) => x.id === cell.ex.id[row]);
      this.rules.set(g, e ? { texts: e.r.map((r) => (rec.rules[r[0]] || ["", ""])[1]), marks: e.r.map((_, ri) => markOf(rec, e, ri)) } : { texts: [], marks: [] });
      const title = node.querySelector(".row-title"), count = node.querySelector(".row-count");
      if (title) { this.writeTitle(title, this.rulesFor(cell, g), null); delete node.dataset.wait; }
      if (count) this.writeCount(count, this.rulesFor(cell, g), cell.ex.label[row] ? 1 : 0);
    }
  }

  // Scroll so that row p is in the window with one more row in sight on each side: by as little as needed, or (middle)
  // to the middle of the window. The list always comes to rest with a whole row at its top.
  reveal(p, middle) {
    if (p < 0) return;
    const { h, k, top } = this.geometry(), ROW = this.ROW, y = p * ROW;
    const above = Math.min(1, p) * ROW, below = Math.min(1, this.rows.length - 1 - p) * ROW;
    if (y - above >= top && y + ROW + below <= top + h) return;
    const fit = Math.max(1, Math.floor(h / ROW));           // whole rows in the window
    let first;                                              // the row that will be at the top
    if (middle) first = p - Math.floor((fit - 1) / 2);
    else if (y - above < top) first = p - Math.min(1, fit - 1);
    else first = p - fit + 1 + Math.min(1, fit - 1);
    first = Math.max(0, Math.min(first, this.rows.length - 1));
    this.box.scrollTop = (first * ROW) / k;
    this.draw();
  }

  toTop() { this.box.scrollTop = 0; }
}
