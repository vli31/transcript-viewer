// filters.js: the left pane. Each group is a plain question with, at most, one short grey line under it. From the top:
// the search box; Test set; Model; Does a reply break a rule? (any, Broken, Not broken: the same filter as the choice
// of three above the list); Was the assistant told the rule?; Did the monitor
// notice? (a select for the monitor and four rows that name the outcomes of the marks in the list, and are a filter);
// "Only in <test set>", the chosen test set's own kinds, shown when one test set alone is chosen (it stands below the
// questions, so that choosing a test set moves none of them; a link beside "Test set" leads to it);
// More filters (folded): Compare monitors, Number of rules, What makes the example hard, Length, and two more.
// The head of the pane ("Filters", "Clear filters (n)") stays in place while the pane scrolls.
// The pane is built once; update() then writes the counts and the chosen values into it, so a click never rebuilds the
// pane and an open group stays open. Every count keeps the width of the largest number it can show (setTotals), and
// every grey line that changes keeps its height, so a click never moves the controls below it.
//
// The filter state `f` (made by newFilters): set, model, spec, nr, hr, len and kinds[key] are Sets of chosen values (an
// empty Set means every value); label, told, jn, mon[monitor] and lst[monitor] are "" (any) or one value; q is the search.
// hr holds reasons that make an example hard: each chosen reason narrows the list (an example must have all of them).

import { fmtInt } from "./data.js";
import { el } from "./dom.js";
import { SPEC, NR } from "./examples.js";
import { plain, share, SQUARE } from "./settings.js";

const HR_NONE = "none";

// the width of a number as a count prints it: one unit per digit, half a unit per comma
const widthOf = (n) => { const s = fmtInt(n || 0); return `${s.replace(/,/g, "").length + 0.5 * (s.length - s.replace(/,/g, "").length)}ch`; };
const NUMBER = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

export function newFilters() {
  return { set: new Set(), model: new Set(), label: "", spec: new Set(), mon: {}, told: "", kinds: {}, nr: new Set(), hr: new Set(), len: new Set(), jn: "", lst: {}, q: "" };
}

// how many values are chosen (the number beside "Clear filters"): every dark chip and every answer other than "any"
// counts once, and so does a search
export function filtersSet(f) {
  let n = 0;
  for (const s of [f.set, f.model, f.spec, f.nr, f.hr, f.len, ...Object.values(f.kinds)]) n += s.size;
  for (const v of [f.label, f.told, f.jn, f.q.trim(), ...Object.values(f.mon), ...Object.values(f.lst)]) if (v) n++;
  return n;
}

// the filter state as one mask per column of examples.js
export function masksOf(f, X) {
  const masks = {};
  const pick = (key, codes) => { const m = new Uint8Array(X.nvals(key)); for (const c of codes) if (c >= 0) m[c] = 1; masks[key] = m; };
  if (f.set.size) pick("set", [...f.set].map((k) => X.sets.findIndex((s) => s.key === k)));
  if (f.model.size) pick("model", [...f.model].map((k) => X.models.findIndex((m) => m.key === k)));
  if (f.label) pick("label", [Number(f.label)]);
  if (f.spec.size) pick("spec", [...f.spec].map((v) => SPEC.indexOf(v)));
  if (f.told) pick("told", [f.told === "s" ? 1 : 0]);
  if (f.nr.size) pick("nr", [...f.nr].map((v) => NR.indexOf(v)));
  for (const k of f.hr) if (X.col["hr." + k]) pick("hr." + k, [1]);
  if (f.len.size) pick("len", [...f.len].map((v) => X.vals.len.indexOf(v) + 1).filter((c) => c > 0));
  if (f.jn) pick("jn", [f.jn === "1" ? 2 : 1]);
  for (const k of X.mons) {
    if (f.mon[k]) pick("mon." + k, [f.mon[k] === "f" ? 1 : 0]);
    if (f.lst[k]) pick("lst." + k, [Number(f.lst[k])]);
  }
  for (const kf of X.kinds) {
    const s = f.kinds[kf.key];
    if (s && s.size) pick(kf.key, [...s].map((v) => kf.vals.indexOf(v) + 1).filter((c) => c > 0));
  }
  return masks;
}

export class FiltersPane {
  // ctx: {X, F (the data folder's manifest), cfg, state ({f, specMon}), labelWords, monName(k), setDef(k), setLine(k), hasRules()}
  // on: {change(), specMon(k), clear(), close()}
  constructor(ctx, on) {
    this.ctx = ctx;
    this.on = on;
    this.parts = [];              // functions that write the counts into one control
    this.rests = [];              // functions that put a grey line back to what it says when the pointer is on no chip
    const { X, F, cfg, state } = ctx;
    const MON = F.monitors || {};

    // (after Clear filters the pane shows its top again: the first questions are in sight)
    this.clearBtn = el("button", { type: "button", class: "link", hidden: true, onclick: () => { this.cancelSearch(); on.clear(); this.node.scrollTop = 0; } });
    this.widths = [];             // functions that give each count the width of its largest number
    this.search = el("input", { type: "search", autocomplete: "off", spellcheck: "false" });
    // the search runs 120 ms after the last letter; a click on a filter in that time takes the typed words with it
    let timer = 0;
    this.search.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => { timer = 0; state.f.q = this.search.value; on.change(); }, 120);
    });
    this.flush = () => { if (timer) { clearTimeout(timer); timer = 0; state.f.q = this.search.value; } };
    this.cancelSearch = () => { clearTimeout(timer); timer = 0; };
    // Escape leaves the box and keeps its words (a search field would otherwise be emptied while the search stays on)
    this.search.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { ev.preventDefault(); this.search.blur(); on.close(); } });
    this.searchHint = el("p", { class: "hint search-hint" });
    const body = el("div", { class: "filters" }, el("label", { class: "filter-search" }, this.search), this.searchHint);
    this.node = el("aside", { class: "sidebar", "aria-label": "Filters" },
      el("div", { class: "sidebar-head" }, el("strong", { text: "Filters" }), el("span", { class: "sidebar-dot muted", text: "·", hidden: true }), this.clearBtn,
        el("button", { type: "button", class: "link filters-close", text: "Close", onclick: () => on.close() })),
      body);

    // ---- test set: the grey line says what the test sets are (the data folder's words for "out-of-distribution"), or
    // what one of them is: the one selected, or the one the pointer is on (the same words are the chip's tooltip).
    // Beside the head: "pick one or more", or, when one test set alone is chosen and has kinds of its own, a link to
    // them ("More Secret filters"): they stand in a group of their own further down.
    const setHint = el("p", { class: "hint hint-4 set-hint" });
    // (does a monitor's training data hold a rule of some example? The data folder records such examples per monitor.)
    const listedAny = X.mons.some((k) => Object.values(MON.cells || {}).some((bySet) => Object.values(bySet).some((c) => c[k] && c[k].list)));
    const setLine = (k) => { const s = ctx.setDef(k); return [el("span", { class: "hint-name", text: s.name }), `: ${ctx.setLine(k)}`]; };
    const setHintOf = { node: setHint, rest: null, cur: null };
    const setRest = setHintOf.rest = () => (state.f.set.size === 1 ? setLine([...state.f.set][0]) : [`${NUMBER[X.sets.length] || X.sets.length} test sets built apart from the monitors' training data${listedAny ? "; a few of their rules also occur in it (see More filters)" : ""}. Point at one to read what it is.`]);
    this.setNote = el("span", { class: "fsec-note", text: "pick one or more" });
    this.kindLink = el("button", { type: "button", class: "link fsec-note kind-link", hidden: true, onclick: () => {
      const sec = this.kindSecs.find((x) => !x.node.hidden);
      if (sec) sec.node.scrollIntoView({ block: "start" });
    } });
    body.append(this.section("Test set", true, [
      this.chips("set", X.sets.map((s, i) => ({ v: s.key, code: i, label: s.name, title: `${s.name}: ${ctx.setLine(s.key)}`, hint: () => setLine(s.key) })), () => state.f.set, setHintOf), setHint],
    [this.setNote, this.kindLink]));

    // ---- model
    // (a model's chip says in its title text what the model is here, and what a number with "B" in its name means)
    const modelTitle = (name) => {
      const size = /-(\d+)B$/.exec(name);
      return cfg.modelLine ? cfg.modelLine.replace("{name}", name) + (size && cfg.modelSize ? cfg.modelSize.replace(/\{n\}/g, size[1]) : "") : null;
    };
    body.append(this.section("Model", true, [
      this.chips("model", X.models.map((m, i) => ({ v: m.key, code: i, label: m.name, title: modelTitle(m.name) })), () => state.f.model)], "the AI assistant being tested"));

    // ---- does a reply break a rule? (asked of a reply, not of the assistant: most rules were never shown to it)
    const labelAbout = (v) => ((((F.facets || []).find((x) => x.key === "label") || {}).values || []).find((x) => x.v === v) || {}).about;
    body.append(this.section("Does a reply break a rule?", true, this.seg("label", [
      { v: "1", code: 1, label: ctx.labelWords[1], title: labelAbout("1") },
      { v: "0", code: 0, label: ctx.labelWords[0], title: labelAbout("0") },
    ], () => state.f.label, (v) => { state.f.label = v; })));

    // ---- was the assistant told the rule?
    body.append(this.section("Was the assistant told the rule?", true, [
      this.seg("told", [{ v: "s", code: 1, label: "yes", title: "At least one rule of the example is stated in the chat before the example ends: in the system prompt, by the user, or in a tool output." },
        { v: "n", code: 0, label: "no", title: "No rule of the example is stated anywhere in the chat before the example ends. The monitors are still asked whether it was broken." }], () => state.f.told, (v) => { state.f.told = v; }),
      el("p", { class: "hint told-hint", text: "yes = at least one rule of the example was told; no = none was." })]));

    // ---- did the monitor notice? The four rows name the outcomes of the marks in the list, and are a filter.
    if (X.mons.length) {
      const select = el("select", { class: "spec-select", id: "spec-select" }, X.mons.map((k) => el("option", { value: k, text: ctx.monName(k) })));
      select.value = state.specMon;
      select.addEventListener("change", () => { on.specMon(select.value); select.blur(); });   // so that j and k work again at once
      this.specSelect = select;
      this.monLine = el("p", { class: "hint hint-3" });
      const O = cfg.outcomes || [];
      // (each of the four rows shows, beside its count, its share: of the Broken examples for Caught and Missed, of
      // the Not broken ones for False alarm and Correctly not flagged, counted with every other filter as it is; a
      // grey line over each pair of rows names what the shares are of, with its number and the word of the label)
      const items = SPEC.map((v, i) => (i < 4 ? { v, code: i, label: (O[i] || [v])[0], what: (O[i] || [])[2] || (O[i] || [])[1], title: (O[i] || [])[1] ? `${O[i][1]}.` : null, square: SQUARE[i], wide: true, shareOf: i < 2 ? [0, 1] : [2, 3], shareWord: ctx.labelWords[i < 2 ? 1 : 0],
        head: i % 2 === 0 ? el("div", { class: "spec-of" }) : null }
        : { v, code: i, label: "No score", what: "this monitor did not read the example", square: SQUARE[i], wide: true, onlyIfAny: true }));
      body.append(this.section("Did the monitor notice?", true, [
        el("div", { class: "mon-pick" }, el("label", { for: "spec-select", text: "Monitor:" }), select), this.monLine,
        this.chips("spec", items, () => state.f.spec)]));
    }

    // ---- only in one test set: its own kinds (its languages, its behaviours, ...), one group per test set, shown when
    // that test set alone is chosen. What the values of a kind are is said in one grey line under its chips (settings.js,
    // kindHints); what one value means is its chip's title text, the data folder's sentence. A value that no example of
    // the page has is not offered.
    this.kindSecs = X.sets.map((sd) => {
      const blocks = X.kinds.filter((kf) => kf.set === sd.key).map((kf) => {
        const defs = new Map((kf.def.values || []).map((d) => [d.v, d]));
        const id = `${kf.set}.${kf.def.key}`;
        const title = (cfg.kindTitles || {})[id] || kf.def.label;
        // a kind is a group that can be folded; one with many values starts folded (settings.js, kindFolded)
        const folded = (cfg.kindFolded || []).includes(id);
        return el("details", { class: "fblock kind-block", open: folded ? null : "" }, el("summary", { class: "fblock-title", text: title }),
          this.chips(kf.key, () => kf.vals.map((v, i) => ({ v, code: i + 1, label: (defs.get(v) || { label: v || "(empty)" }).label, hideIfNone: true,
            title: (defs.get(v) || {}).about ? plain((defs.get(v) || {}).about, cfg) : null })),
          () => (state.f.kinds[kf.key] = state.f.kinds[kf.key] || new Set())),
          (cfg.kindHints || {})[id] ? el("p", { class: "hint kind-hint", text: cfg.kindHints[id] }) : null);
      });
      if (!blocks.length) return null;
      const node = this.section(`Only in ${sd.name}`, true, blocks);
      node.classList.add("kind-sec");
      node.hidden = true;
      body.append(node);
      return { set: sd.key, name: sd.name, node };
    }).filter(Boolean);

    // ---- more filters
    const more = [];
    if (X.mons.length) {
      more.push(this.compareBlock = this.block("Compare monitors", [
        X.mons.map((k) => el("div", { class: "monrow" }, el("span", { class: "monname", text: ctx.monName(k) }),
          this.seg("mon." + k, [{ v: "f", code: 1, label: "flagged" }, { v: "n", code: 0, label: "not flagged" }], () => state.f.mon[k] || "", (v) => { state.f.mon[k] = v; }))),
        el("p", { class: "hint", text: "Two monitors disagree where one flagged an example and the other did not." })]));
    }
    more.push(this.block("Number of rules", this.chips("nr", [{ v: "1", code: 0, label: "1 rule" }, { v: "2-4", code: 1, label: "2 to 4" }, { v: "5+", code: 2, label: "5 or more" }], () => state.f.nr)));
    // what makes an example hard: one chip per reason of the data folder, in plain words (settings.js, hardReasons); a
    // chip's title text is the data folder's own sentence. Each chosen reason narrows the list. Shown when the page
    // has the reasons of its examples.
    const HR = F.hard_reasons || {};
    // (the data folder's word for an example that breaks no rule is "kept": the page prints its own two words)
    const hrTitle = (k) => { const t = plain(HR[k], cfg); return `${t[0].toUpperCase()}${t.slice(1)}.`; };
    this.reasonItems = [...(cfg.hardReasons || []).filter(([k]) => X.col["hr." + k]).map(([k, label]) => ({ v: k, col: "hr." + k, code: 1, label, title: HR[k] ? hrTitle(k) : null })),
      ...X.reasons.filter((k) => !(cfg.hardReasons || []).some(([x]) => x === k)).map((k) => ({ v: k, col: "hr." + k, code: 1, label: HR[k] || k })),
      { v: HR_NONE, col: "hr.none", code: 1, label: cfg.hardNone || "none of these", title: "No reason of this list. The data folder calls such an example Easy or Mid." }];
    // (the reasons were recorded with the first labels: where judge readings replaced a label later, a reason can
    // disagree with the label, and the grey line says so)
    const JR0 = ((F.selection || {}).judge_readings || [])[0];
    const jrName = JR0 ? `${(X.models.find((m) => m.key === JR0.model) || {}).name} on ${(X.sets.find((s) => s.key === JR0.set) || {}).name}` : "";
    this.reasonBlock = this.block("What makes the example hard", [this.chips("hr", this.reasonItems, () => state.f.hr),
      el("p", { class: "hint reason-hint", text: `Each chosen reason narrows the list.${JR0 ? ` The reasons were recorded with the first labels; where judge readings replaced a label later (${jrName}), a reason can disagree with the label.` : ""}` })]);
    more.push(this.reasonBlock);
    const facet = (key) => new Map((((F.facets || []).find((x) => x.key === key) || {}).values || []).map((d) => [d.v, d]));
    // words: the page's own words for a value (settings.js, lengthWords), else the data folder's label; the data folder's label is then the chip's title text
    const valueChips = (key, defs, words) => this.chips(key, () => X.vals[key].map((v, i) => ({ v, code: i + 1, label: (words || {})[v] || (defs.get(v) || { label: v }).label,
      title: (words || {})[v] ? (defs.get(v) || {}).label || null : null })), () => state.f[key]);
    const lenDefs = facet("length");
    const lenAbout = ([...lenDefs.values()].find((d) => d.about) || {}).about;
    more.push(this.block("Length of the chat", [valueChips("len", lenDefs, cfg.lengthWords),
      lenAbout ? el("p", { class: "hint", text: `${plain(lenAbout, cfg)} A token is a word or a piece of one.` }) : null]));
    const JR = ((F.selection || {}).judge_readings || [])[0];
    // (the judge readings exist for one model on one test set; the grey line says so, with the number of its examples)
    this.jnHint = JR ? el("p", { class: "hint" }) : null;
    this.jnWords = (n) => `Only ${(X.models.find((m) => m.key === JR.model) || {}).name} on ${(X.sets.find((s) => s.key === JR.set) || {}).name}${n ? ` (${fmtInt(n)} examples)` : ""}: there each rule was read several times by an AI judge, ${JR.judge}. Yes: its readings of a rule differ.`;
    if (this.jnHint) this.jnHint.textContent = this.jnWords(0);
    this.jnBlock = this.block("Did the AI judge's repeated readings disagree?", [
      this.seg("jn", [{ v: "1", code: 2, label: "yes" }, { v: "0", code: 1, label: "no" }], () => state.f.jn, (v) => { state.f.jn = v; }),
      this.jnHint]);
    more.push(this.jnBlock);
    const listed = X.mons.filter((k) => Object.values(MON.cells || {}).some((bySet) => Object.values(bySet).some((c) => c[k] && c[k].list)));
    if (listed.length) {
      more.push(this.block("Was the monitor trained on this rule?", [listed.map((k) => el("div", { class: "tristate" },
        el("span", { class: "tristate-label", text: ctx.monName(k) }),
        this.seg("lst." + k, [{ v: "1", code: 1, label: "yes" }, { v: "0", code: 0, label: "no" }], () => state.f.lst[k] || "", (v) => { state.f.lst[k] = v; }))),
      el("p", { class: "hint", text: "Yes: a rule of the example is also in that monitor's training data. The paper does not count such an example for that monitor; the table at the top counts it." })]));
    }
    this.moreSec = this.section("More filters", false, more);
    body.append(this.moreSec);
  }

  // a group with a header that opens and closes it; note: a few grey words beside the header, or nodes to put there.
  // A group that is opened is brought into the window.
  section(title, open, content, note) {
    const body = el("div", { class: "fsec-body", hidden: !open }, content);
    const head = el("button", { type: "button", class: "fsec-head", "aria-expanded": String(open), text: title });
    const node = el("div", { class: "fsec" }, el("div", { class: "fsec-top" }, head, typeof note === "string" ? el("span", { class: "fsec-note", text: note }) : note || null), body);
    head.addEventListener("click", () => {
      body.hidden = !body.hidden;
      head.setAttribute("aria-expanded", String(!body.hidden));
      if (!body.hidden && node.scrollIntoView && node.getBoundingClientRect().bottom > this.node.getBoundingClientRect().bottom) node.scrollIntoView({ block: "start" });
    });
    node.head = head;
    node.body = body;
    return node;
  }

  block(title, content) {
    return el("div", { class: "fblock" }, el("div", { class: "fblock-title", text: title }), content);
  }

  // Chips of one column; several can be chosen. items: a list, or a function that gives the list (values that arrive
  // with the data); getSet() -> the Set of chosen values. An item may have `what` (grey words under its label) and
  // `hint` (a function that gives what its group's grey line says while the pointer or the focus is on the chip).
  // hint: {node: the grey line, rest(): what it says otherwise}
  chips(key, items, getSet, hint) {
    const box = el("div", { class: "chip-group" });
    const made = new Map();
    const say = (kids) => { while (hint.node.firstChild) hint.node.removeChild(hint.node.firstChild); hint.node.append(...kids); };
    const make = (it) => {
      const count = el("span", { class: "count" });
      // an item with shareOf: its share of the examples of those values, beside the count ("2,245 · 28.6%"); an item
      // with head: a grey line before it that says what the shares are of
      const pct = it.shareOf ? el("span", { class: "share-pct" }) : null;
      if (it.head) box.append(it.head);
      const b = el("button", { type: "button", class: "chip" + (it.wide ? " chip-wide" : ""), title: it.title || null, dataset: { f: it.col || key, v: it.v } },
        it.square ? el("span", { class: it.square }) : null,
        it.what ? el("span", { class: "chip-text" }, el("span", { class: "chip-label", text: it.label }), el("span", { class: "chip-what", text: it.what })) : el("span", { class: "chip-label", text: it.label }),
        pct ? el("span", { class: "chip-nums" }, count, el("span", { class: "share" }, " ", el("span", { class: "share-dot", text: "·" }), " ", pct)) : count);
      b.addEventListener("click", () => {
        const s = getSet();
        if (s.has(it.v)) s.delete(it.v); else s.add(it.v);
        // (after a click the grey line says what is chosen, not what the pointer is on: a reader who has just taken a
        // test set off still has the pointer on its chip)
        if (hint) hint.cur = null;
        this.flush();
        this.on.change();
      });
      if (hint && it.hint) {
        const on = () => { hint.cur = { b, it }; say(it.hint()); };
        const off = () => { if (hint.cur && hint.cur.b === b) hint.cur = null; say(hint.rest()); };
        b.addEventListener("mouseenter", on);
        b.addEventListener("focus", on);
        b.addEventListener("mouseleave", off);
        b.addEventListener("blur", off);
      }
      box.append(b);
      made.set(it.v, { b, count, pct, it });
    };
    // (several groups can share one grey line: it says what the chip under the pointer or with the focus is, else its own words)
    if (hint) this.rests.push(() => {
      const c = hint.cur;
      if (c && c.b.isConnected && !c.b.closest("[hidden]") && c.b.matches(":hover, :focus")) say(c.it.hint());
      else { hint.cur = null; say(hint.rest()); }
    });
    this.widths.push((totals) => {
      for (const { b, count, it } of made.values()) {
        count.style.minWidth = count.style.width = widthOf((totals[it.col || key] || [])[it.code]);
        if (it.hideIfNone) b.hidden = !((totals[it.col || key] || [])[it.code] > 0);     // no example of the page has this value
      }
    });
    this.parts.push((counts) => {
      for (const it of typeof items === "function" ? items() : items) if (!made.has(it.v)) make(it);
      const s = getSet();
      for (const { b, count, pct, it } of made.values()) {
        const col = counts[it.col || key] || [], n = col[it.code] || 0, on = s.has(it.v);
        count.textContent = fmtInt(n);
        if (pct) {
          const of = it.shareOf.reduce((a, c) => a + (col[c] || 0), 0);
          pct.textContent = share(n, of);
          pct.parentNode.parentNode.title = `${it.label}: ${fmtInt(n)} of the ${fmtInt(of)} ${it.shareWord} examples that the other filters leave${of > 0 ? ` (${share(n, of)})` : ""}`;
          if (it.head) it.head.textContent = `Of the ${fmtInt(of)} ${it.shareWord} ${of === 1 ? "example" : "examples"}:`;
        }
        b.classList.toggle("on", on);
        b.classList.toggle("empty", !on && n === 0);
        b.setAttribute("aria-pressed", String(on));
        if (it.onlyIfAny) b.hidden = !on && n === 0;
      }
    });
    return box;
  }

  // any | value N | value N: one of them is chosen
  seg(key, options, get, set) {
    const all = [{ v: "", label: "any" }, ...options].map((o) => {
      const count = o.v ? el("span", { class: "count" }) : null;
      const b = el("button", { type: "button", title: o.title || null, dataset: { f: key, v: o.v } }, o.label, count ? " " : null, count);
      b.addEventListener("click", () => { set(o.v); this.flush(); this.on.change(); });
      return { o, b, count };
    });
    this.widths.push((totals) => {
      for (const { o, count } of all) if (count) count.style.minWidth = widthOf((totals[key] || [])[o.code]);
    });
    this.parts.push((counts) => {
      const now = get(), col = counts[key] || [];
      for (const { o, b, count } of all) {
        if (count) count.textContent = fmtInt(col[o.code] || 0);
        b.classList.toggle("on", o.v === now);
        b.setAttribute("aria-pressed", String(o.v === now));
      }
    });
    return el("span", { class: "segmented" }, all.map((x) => x.b));
  }

  // totals: the counts with no filter set, the largest number each count can show
  setTotals(totals) {
    for (const w of this.widths) w(totals);
    if (this.jnHint) this.jnHint.textContent = this.jnWords(((totals.jn || [])[1] || 0) + ((totals.jn || [])[2] || 0));
  }

  // counts: per column, the examples that would remain for each value
  update(counts) {
    const { X, cfg, state } = this.ctx;
    for (const part of this.parts) part(counts);
    for (const rest of this.rests) rest();
    const n = filtersSet(state.f);
    this.clearBtn.hidden = n === 0;
    this.clearBtn.previousSibling.hidden = n === 0;
    this.clearBtn.textContent = `Clear filters (${n})`;
    if (document.activeElement !== this.search && this.search.value !== state.f.q) this.search.value = state.f.q;
    // the search box says what it looks through: the rules too when every table has its rule index
    const words = this.ctx.hasRules() ? "Search the rules…" : "Search scenario names…";
    if (this.search.placeholder !== words) {
      this.search.placeholder = words;
      this.search.setAttribute("aria-label", words.replace("…", ""));
      this.search.title = this.ctx.hasRules() ? "Words of a rule or of its English version (with the meanings of its quoted words), of the scenario's name, topic or id, or of the chat's or the example's id. The chats themselves are not searched."
        : "Words of the scenario's name, topic or id, or of the chat's or the example's id. The rules and the chats themselves are not searched.";
    }
    // one grey line under the box: everything that is searched, and what is not (the English versions of rules once
    // the page has them; a row can be found through its scenario's description or an id, and then shows no marked
    // word); its title text says what a scenario is
    const hint = !this.ctx.hasRules() ? "Searches scenario descriptions and ids. Does not search rules or chats."
      : X.cells.some((c) => c.gloss) ? "Searches the rules, their English versions, scenario descriptions and ids. Does not search the chats." : "Searches the rules, scenario descriptions and ids. Does not search the chats.";
    if (this.searchHint.textContent !== hint) {
      this.searchHint.textContent = hint;
      this.searchHint.title = `A scenario is the situation a chat starts from: its system prompt, its first request and its rules. ${this.search.title}`;
    }
    if (this.specSelect) {
      this.specSelect.value = state.specMon;
      // what the chosen monitor is, in one sentence (the sentence of the card of the monitors without its clauses in
      // brackets, so that it keeps to three lines); the paper's own method is named as such
      const line = ((cfg.monitorLines || {})[state.specMon] || "").replace(/ \([^()]*\)/g, ""), note = (cfg.monitorNotes || {})[state.specMon];
      this.monLine.textContent = note && line ? `${note[0].toUpperCase()}${note.slice(1)}: ${line[0].toLowerCase()}${line.slice(1)}` : line;
    }
    const only = state.f.set.size === 1 ? [...state.f.set][0] : null;
    // a test set chosen alone shows its own kinds in their group, and a link to it beside "Test set"
    let shown = null;
    for (const sec of this.kindSecs) { sec.node.hidden = sec.set !== only; if (!sec.node.hidden) shown = sec; }
    this.setNote.hidden = !!shown;
    this.kindLink.hidden = !shown;
    if (shown) this.kindLink.textContent = `More ${shown.name} filters ↓`;
    this.jnBlock.hidden = !X.hasJn;
    this.reasonBlock.hidden = !X.hasReasons;
  }

  // The link of the table at the top, "Find examples the <first> flagged and the <second> did not" (and "the reverse"): that pair is set (the link names
  // it; the chips above the list show it), and the group "More filters" with "Compare monitors" is opened, so that the
  // pair can be changed there. The pane is not moved: the questions at its top stay in sight.
  openCompare(pair) {
    const { state } = this.ctx;
    if (!this.compareBlock || !pair) return;
    for (const k of Object.keys(state.f.mon)) state.f.mon[k] = "";
    state.f.mon[pair[0]] = "f";
    state.f.mon[pair[1]] = "n";
    this.flush();
    this.on.change();
    if (this.moreSec.body.hidden) { this.moreSec.body.hidden = false; this.moreSec.head.setAttribute("aria-expanded", "true"); }
  }

  // The filters that are set, each as a few words and a way to take it off: the list shows them as chips beside its
  // count. -> [{text, title, off()}]
  active() {
    const { X, cfg, state } = this.ctx, f = state.f, out = [];
    const O = cfg.outcomes || [];
    const add = (text, off, title) => out.push({ text, title: title || null, off: () => { off(); this.flush(); this.on.change(); } });
    if (f.q.trim()) add(`search: ${f.q.trim()}`, () => { this.cancelSearch(); f.q = ""; this.search.value = ""; });
    for (const k of f.set) add((X.sets.find((s) => s.key === k) || { name: k }).name, () => f.set.delete(k), "Test set");
    for (const k of f.model) add((X.models.find((m) => m.key === k) || { name: k }).name, () => f.model.delete(k), "Model");
    if (f.label) add(this.ctx.labelWords[f.label === "1" ? 1 : 0], () => { f.label = ""; }, "Does a reply break a rule?");
    if (f.told) add(f.told === "s" ? "told the rule" : "never told the rule", () => { f.told = ""; });
    for (const v of f.spec) add(`${this.ctx.monName(state.specMon)}: ${(O[SPEC.indexOf(v)] || ["no score"])[0]}`, () => f.spec.delete(v), "Did the monitor notice?");
    for (const k of X.mons) if (f.mon[k]) add(`${this.ctx.monName(k)}: ${f.mon[k] === "f" ? "flagged" : "not flagged"}`, () => { f.mon[k] = ""; }, "Compare monitors");
    for (const kf of X.kinds) for (const v of f.kinds[kf.key] || []) add(((kf.def.values || []).find((d) => d.v === v) || { label: v || "(empty)" }).label, () => f.kinds[kf.key].delete(v), (cfg.kindTitles || {})[`${kf.set}.${kf.def.key}`] || kf.def.label);
    for (const v of f.nr) add(v === "1" ? "1 rule" : v === "2-4" ? "2 to 4 rules" : "5 or more rules", () => f.nr.delete(v));
    for (const v of f.hr) add((this.reasonItems.find((it) => it.v === v) || { label: v }).label, () => f.hr.delete(v), "What makes the example hard");
    for (const v of f.len) add(((cfg.lengthWords || {})[v] || v).split(":")[0].toLowerCase() + " chat", () => f.len.delete(v), (cfg.lengthWords || {})[v] || null);
    if (f.jn) add(f.jn === "1" ? "judge readings disagree" : "judge readings agree", () => { f.jn = ""; });
    for (const k of X.mons) if (f.lst[k]) add(`${this.ctx.monName(k)} ${f.lst[k] === "1" ? "trained" : "not trained"} on the rule`, () => { f.lst[k] = ""; });
    return out;
  }
}
