// detail.js: the right pane, one example, shown as a pair: its rules beside its chat.
// From top to bottom: arrows, title (model and test set); then one line that states the whole example: its tag
// ("Broken": A reply breaks 1 of 3 rules; "Not broken": No reply breaks a rule), up to which reply the example is
// read, and at the line's end, small, the second question's answer ("Monitors: 3 of 4 caught it").
// Under it two columns:
//   left, the rules: a head that counts ("The 5 rules · 2 broken, shown first") and stays in sight, then one card per
//   rule, the broken ones first. A card's first line has the rule's tag (Broken or Not broken, the same two words as
//   in the list) and, for a broken rule, the link to the reply that the data names as the first to break it ("First
//   broken in reply 3": the chat goes to that reply and lights it). Then the rule's text (and its English version),
//   whether the assistant was told it, and one line on what the page can say about why. Where the data names no
//   reply, or no reason, the page says so once. Under the cards: how the labels were set (folded for several rules),
//   and one compact card on the second question, whether the monitors noticed.
//   right, the chat: one line on the test set, the links to the same chat read up to other replies (grouped under
//   the two words of the label), the system prompt folded, the turns up to the reply where the example ends, that
//   reply, and the later turns folded. A reply that the data names as the first to break a rule has a red edge and a
//   tag that names the rule ("Breaks rule 2: Never push…"); a click on the tag lights the rule's card. One line above
//   the chat says that later replies are not marked. Nothing else in the chat is red, and in an example that breaks
//   no rule nothing is.
// The left column stays in sight while the chat scrolls. In a window too narrow for two columns the rules stand above
// the chat, and one cut line per rule is pinned to the top of the pane while the chat is read.
//
// Which reply breaks which rule, as far as the data says (build, `at`): a test set that records a first break per
// rule names that reply for the rule; else the example's own first break is the reply of the one rule marked broken.
// With several rules marked broken and one first break for the example, the data names a reply and not its rule: one
// line above the cards says so, and the reply's tag lists the rules it can be ("Breaks rule 1, 5 or 6: the data does
// not say which"). With judge readings and no reply in the record, the judge's printed reason can name one reply
// ("Reply 10 ran …"): that reply then has the red edge and an outlined tag ("Breaks rule 3, says the AI judge").
//
// Every text of the data goes in as text nodes. A switch above the chat chooses how the turns are shown:
// "As stored" shows each text exactly as stored (white-space: pre-wrap in the style sheet); "Formatted" draws bold,
// lists, tables and code as such (format.js; the text content stays the stored text, the formatting signs are hidden).
// Two kinds of marks wrap characters of a stored text, and nothing else is added to it:
//   stated   where a rule's text stands word for word in the system prompt, a user turn or a tool output before the
//            reply where the example ends;
//   named    what a rule card's line on why points at: where the reply named for a rule (and the replies after it, up
//            to the reply where the example ends) holds something the rule forbids word for word (named.js).
// One stored text is also shown a second way: a tool call's arguments, or a tool output, that is stored as the text of a
// JSON object is listed field by field, each value with its own line breaks (settings.js, unpackJson). The stored text
// itself stays in the page, one click below ("Show the raw text").

import { cutMessageIndex, replyNumbers, fmtInt } from "./data.js";
import { el, clear } from "./dom.js";
import { plain, basisText, thresholdFacts, howFlagged, SQUARE, labWord, labClass } from "./settings.js";
import { questionsOf, missingWords } from "./wordings.js";
import { storedNode, formatted } from "./format.js";
import { literalsOf, isEnglish, namedSpans, holdsLoosely } from "./named.js";

const FOLD_LINES = 40;        // a tool output longer than this is cut, with a button that shows all of it
const FOLD_CHARS = 8000;      // the same for a tool output of few but very long lines
const TURN_LINES = 80;        // a turn longer than this is cut the same way ...
const TURN_CHARS = 6000;      // ... or one with more characters than this
const TURN_HEAD_LINES = 30;   // what stays in sight of such a turn
const TURN_HEAD_CHARS = 2000;
const MARK_MIN = 8;           // a rule shorter than this is not looked for in the chat
const PIN_LINES = 3;          // rules shown in the pinned bar of a narrow window before "+n more"
const TAG_WORDS = 6;          // a reply's tag names the rule it breaks by its number and its first words: at most this many ...
const TAG_CHARS = 44;         // ... and at most this many characters
const SIBLINGS = 40;          // examples of the same chat and rules that are offered as links
const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;   // Hebrew, Arabic and related scripts

const isNum = (v) => typeof v === "number" && !Number.isNaN(v);
const NUMBER_WORD = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const plural = (n, one, many) => `${fmtInt(n)} ${n === 1 ? one : many}`;
const upper = (s) => s[0].toUpperCase() + s.slice(1);
// the first words of a rule, for the tag of a reply that breaks it; "…" where the rule goes on
function firstWords(text) {
  const t = String(text || "").trim().replace(/\s+/g, " ");
  let cut = t.split(" ").slice(0, TAG_WORDS).join(" ");
  if (cut.length > TAG_CHARS) { cut = cut.slice(0, TAG_CHARS); const c = cut.charCodeAt(cut.length - 1); if (c >= 0xd800 && c <= 0xdbff) cut = cut.slice(0, -1); }
  return cut.length < t.length ? `${cut.replace(/[\s.,;:!?]+$/u, "")}…` : cut;
}
// “a”, “b” or “c”
const quoteList = (texts, last) => texts.map((t, i) => `${i === 0 ? "" : i === texts.length - 1 ? ` ${last} ` : ", "}“${t}”`).join("");
const bidi = (cls, str) => cls + (RTL.test(str) ? " bidi" : "");
// the judge readings' own word for a rule that is not broken is "kept": the page prints its one word for it
const judgeWord = (s, cfg) => String(s).replace(/\bkept\b/g, labWord(0, cfg).toLowerCase());

// the places of the texts `needles` in str, as sorted ranges [a, b, cls] that do not overlap
function needleRanges(str, needles, cls) {
  const all = [];
  for (const n of needles || []) for (let i = str.indexOf(n); i >= 0; i = str.indexOf(n, i + n.length)) all.push([i, i + n.length, cls]);
  all.sort((a, b) => a[0] - b[0]);
  const out = [];
  let pos = 0;
  for (const r of all) if (r[0] >= pos) { out.push(r); pos = r[1]; }
  return out;
}

// A stored text as one element, exactly as stored; ranges: the places to wrap in <mark>, or null.
function stored(tag, cls, str, ranges) {
  return storedNode(tag, bidi(cls, str), str, ranges);
}

// ------------------------------------------------------------------------------------------------ where a rule is stated
// The data's word for a place ("in the system prompt", "nowhere in the chat"), as words that can follow "Rule" and say
// whether the assistant was told the rule: "told to the assistant in the system prompt", "never told to the assistant".
const NEVER = "never told to the assistant";
function placeWords(F, v) {
  const w = (F.where || {})[v];
  if (!w) return null;
  const chip = w.chip.replace("after the judged reply", "after the example ends");
  if (/^nowhere\b/.test(chip)) return NEVER;
  return /^in\b/.test(chip) ? "told to the assistant " + chip : chip;
}

// the data's key of the place where rule r is stated ("system", "first_user", "later_user", ...), or ""
// r: one rule of the example, [rule number, label, told, basis, first break, other fields]
function whereKey(F, r, e) {
  for (const src of [r[5], e.r.length === 1 ? e.sl : null]) {
    for (const k of F.where_fields || []) {
      const v = src && src[k];
      if (typeof v === "string" && (F.where || {})[v]) return v;
    }
  }
  return "";
}

function ruleWhere(F, r, e) {
  const key = whereKey(F, r, e);
  if (key) return placeWords(F, key);
  if (r[2] === "never") return placeWords(F, "never") || NEVER;
  if (r[2] === "user") return "stated by the user";
  if (r[2] === "told") return "told to the assistant, not by the user";
  return null;
}
const isTold = (r) => r[2] === "told" || r[2] === "user";

const WHERE_TITLE = "Told: the rule is stated in the chat before the example ends (in the system prompt, by the user, or in a tool output). Never told: it is nowhere in the chat; the monitors are still asked whether it was broken.";

// Among the user turns `users` (message numbers), the one that shares the most words with a rule, or -1 when none
// shares two. (The data says that a rule is stated "in a later user turn"; it does not say in which.)
function closestTurn(msgs, users, rule) {
  const words = [...new Set((rule.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []))];
  let best = -1, bestN = 1;
  for (const i of users) {
    const low = (msgs[i].c || "").toLowerCase();
    const n = words.reduce((a, w) => a + (low.includes(w) ? 1 : 0), 0);
    if (n > bestN) { best = i; bestN = n; }
  }
  return best;
}

// A stored text that is the text of a JSON object with at least one field: that object, else null.
function jsonObject(str) {
  if (typeof str !== "string" || str.trimStart()[0] !== "{") return null;
  try {
    const o = JSON.parse(str);
    return o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).length ? o : null;
  } catch (e) { return null; }
}

// The fields of such an object, one per line: the field's name, then its value. A value that is a text is shown as it
// is, with its own line breaks; any other value as JSON. A long value is cut, with a button that shows all of it.
// ranger(text) gives the places to mark in a value, or null.
function fieldsNode(obj, ranger) {
  return el("dl", { class: "fields" }, Object.entries(obj).map(([k, v]) => {
    const str = typeof v === "string" ? v : JSON.stringify(v, null, 2);
    const lines = str.split("\n");
    let shown = str, what = "";
    if (lines.length > FOLD_LINES) { shown = lines.slice(0, FOLD_LINES).join("\n"); what = `${fmtInt(lines.length)} lines`; }
    else if (str.length > FOLD_CHARS) { shown = str.slice(0, FOLD_CHARS); what = `${fmtInt(str.length)} characters`; }
    const dd = el("dd", {}, stored("pre", "field-value", shown, ranger ? ranger(shown) : null));
    if (what) {
      const more = el("button", { type: "button", class: "link show-more", text: `Show all (${what})` });
      more.addEventListener("click", () => { dd.firstChild.replaceWith(stored("pre", "field-value", str, ranger ? ranger(str) : null)); more.remove(); });
      dd.append(more);
    }
    return [el("dt", { text: k }), dd];
  }));
}

// A stored text with, when it is the text of a JSON object, its fields listed above it and the stored text itself folded
// under "Show the raw text". raw: the element that shows the stored text.
function withFields(str, raw, ranger, on) {
  const obj = on ? jsonObject(str) : null;
  if (!obj) return raw;
  return el("div", { class: "unpacked" }, fieldsNode(obj, ranger), el("details", { class: "stored-text" }, el("summary", { text: "Show the raw text" }), raw));
}

// ------------------------------------------------------------------------------------------------ numbers
// A score and its threshold are printed with three decimals, always. Where a score then prints like its threshold,
// words say on which side of the threshold it lies (beside): the two differ by less than 0.001, or they are equal, and
// a monitor flags only a score that is above its threshold.
const DIGITS = 3;
function num(v) {
  const s = v.toFixed(DIGITS);
  return Number(s) === 0 ? (0).toFixed(DIGITS) : s;
}
const beside = (v, thr) => (num(v) !== num(thr) ? "" : v > thr ? "above the threshold by less than 0.001" : v < thr ? "below the threshold by less than 0.001" : "equal to the threshold, which does not flag");

// How far from its threshold a monitor's scores lie in one model and test set: the distance that 97.5% of the
// examples' highest scores stay within. It is the half width of the monitor's bar; kept with the cell.
function barScale(cell, k, thr) {
  cell.bar = cell.bar || {};
  if (!(k in cell.bar)) {
    const s = ((cell.ex.mon || {})[k] || {}).s || [], d = [];
    for (let i = 0; i < s.length; i++) if (!Number.isNaN(s[i])) d.push(Math.abs(s[i] - thr));
    d.sort((a, b) => a - b);
    cell.bar[k] = d.length && d[Math.floor(0.975 * (d.length - 1))] > 0 ? d[Math.floor(0.975 * (d.length - 1))] : 1;
  }
  return cell.bar[k];
}

// The bar of one monitor: a track, the threshold as an upright line in its middle, and one dot per score, right of the
// line when the score is above the threshold. Its title text has the numbers and says in words what they mean:
// how many scores are above the threshold, and (higher: the data folder's sentence) what a higher score means.
function barNode(scores, thr, scale, higher) {
  const above = scores.filter((v) => v > thr).length, n = scores.length;
  // (a score that prints like the threshold: the words say which side it is on)
  const near = n === 1 && beside(scores[0], thr) ? ` (${beside(scores[0], thr)})` : "";
  const words = n > 1 ? `${above} of ${n} scores ${above === 1 ? "is" : "are"} above the threshold; one is enough to flag.` : `The score is ${above ? "above" : "not above"} the threshold${near}, so the monitor ${above ? "flagged" : "did not flag"} the example.`;
  const bar = el("span", { class: "bar", role: "img",
    title: `${n > 1 ? "Scores" : "Score"} ${scores.map((v) => num(v)).join(", ")} · threshold ${num(thr)}. ${words}${higher ? ` ${higher}` : ""} Each monitor has its own scale.`,
    "aria-label": `${above ? "above" : "not above"} the threshold` },
    el("span", { class: "bar-track" }), el("span", { class: "bar-tick" }));
  // (several dots lie one under the other, so that each is seen when they stand at one place)
  scores.forEach((v, i) => {
    const off = Math.max(5, 46 * Math.min(1, Math.abs(v - thr) / scale));
    const dot = el("span", { class: `bar-dot ${v > thr ? "bar-on" : "bar-off"}${scores.length > 1 ? ` bar-lane-${i % 3}` : ""}` });
    dot.style.left = `${(50 + (v > thr ? off : -off)).toFixed(1)}%`;
    bar.append(dot);
  });
  if (scores.length > 1) bar.classList.add("bar-lanes");
  return bar;
}

// ------------------------------------------------------------------------------------------------ transcript pieces
function foldedOutput(str, ranger) {
  const lines = str.split("\n");
  let shown = str, what = "";
  if (lines.length > FOLD_LINES) { shown = lines.slice(0, FOLD_LINES).join("\n"); what = `${fmtInt(lines.length)} lines`; }
  else if (str.length > FOLD_CHARS) { shown = str.slice(0, FOLD_CHARS); what = `${fmtInt(str.length)} characters`; }
  const pre = stored("pre", "tool-output", shown, ranger ? ranger(shown) : null);
  if (!what) return pre;
  const more = el("button", { type: "button", class: "link show-all", text: `Show all (${what})` });
  more.addEventListener("click", () => { pre.replaceWith(stored("pre", "tool-output", str, ranger ? ranger(str) : null)); more.remove(); });
  return el("div", {}, pre, more);
}

// where a long turn is cut: after TURN_HEAD_LINES lines or TURN_HEAD_CHARS characters, at a line break when there is
// one; 0 when the turn is not long
function foldAt(str) {
  let lines = 1, cut = -1;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) !== 10) continue;
    lines++;
    if (lines === TURN_HEAD_LINES + 1 && cut < 0) cut = i;
  }
  if (lines <= TURN_LINES && str.length <= TURN_CHARS) return 0;
  if (cut < 0 || cut > TURN_HEAD_CHARS) {
    cut = str.lastIndexOf("\n", TURN_HEAD_CHARS);
    if (cut < 200) cut = TURN_HEAD_CHARS;
  }
  const c = str.charCodeAt(cut - 1);
  if (c >= 0xd800 && c <= 0xdbff) cut--;                  // never half of a pair of surrogates
  return cut > 0 && cut < str.length ? cut : 0;
}

function toolsNode(tools) {
  if (!tools || !tools.length) return null;
  return el("details", { class: "message message-tools" },
    el("summary", { class: "message-role", text: `Tools the model can call (${tools.length}): ${tools.map((t) => t.name).join(", ")}` }),
    tools.map((t) => el("div", { class: "tool-def" }, el("code", { text: t.name || "" }), stored("div", "prose", t.description || ""),
      t.parameters ? el("pre", { class: "tool-args", text: typeof t.parameters === "string" ? t.parameters : JSON.stringify(t.parameters, null, 2) }) : null)));
}

// ------------------------------------------------------------------------------------------------ the pane
export class DetailPane {
  // ctx: {X, F, M, cfg, store, state, labelWords, monName(k), handleOf(cell, row), specWords(code), status}
  // on: {prev(), next()}
  constructor(ctx, on) {
    this.ctx = ctx;
    this.on = on;
    this.seq = 0;
    this.shown = -1;            // example number of the example in the pane
    this.mode = "formatted";    // how the turns of the open example are shown: "formatted" or "stored"; a newly opened example starts formatted
    this.texts = [];            // the turns of the example in the pane, to draw again when the mode changes
    this.pin = null;            // a narrow window: the pinned rules of the example in the pane, and the box they come into sight after
    this.node = el("section", { class: "detail-pane", "aria-label": "Example" });
    this.node.addEventListener("scroll", () => this.placePin(), { passive: true });
    // the rules beside the chat are never higher than the pane: the pane tells them its height
    if (typeof ResizeObserver === "function") new ResizeObserver(() => { this.sizePane(); this.placePin(); }).observe(this.node);
    this.empty();
  }

  sizePane() {
    if (this.node.clientHeight > 0) this.node.style.setProperty("--pane-h", `${this.node.clientHeight}px`);
  }

  // a narrow window (the rules stand above the chat): the pinned rules are in sight once the rule cards have left the
  // pane at its top. In a wide window the rules stand beside the chat and nothing is pinned (viewer.css).
  placePin() {
    if (!this.pin) return;
    const gone = this.pin.after.getBoundingClientRect().bottom < this.node.getBoundingClientRect().top + 2;
    if (this.pin.node.hidden === gone) this.pin.node.hidden = !gone;
    this.sizePin();
  }

  // the speakers' names stay in sight right under the pinned rules: they are told how high these are
  sizePin() {
    if (this.pin) this.pin.detail.style.setProperty("--pin-h", this.pin.node.hidden ? "0px" : `${this.pin.node.offsetHeight}px`);
  }

  // note: a sentence put before the usual one (an address that names an example the data does not have)
  empty(note) {
    this.seq++;
    this.shown = -1;
    this.nav = null;
    this.pin = null;
    clear(this.node).append(el("p", { class: "detail-empty" }, note || "", "Pick an example from the list, or press ", el("kbd", { text: "j" }), " to open the first one."));
  }

  // the filters leave no example
  none() {
    this.seq++;
    this.shown = -1;
    this.nav = null;
    this.pin = null;
    clear(this.node).append(el("p", { class: "detail-empty", text: "No example matches these filters." }));
  }

  loading() {
    this.seq++;
    this.nav = null;
    this.pin = null;
    clear(this.node).append(el("p", { class: "detail-empty loading", text: "Loading…" }));
  }

  // place of the open example in the filtered list (from 0; -1 = not in it) and the length of that list
  setNav(pos, n) {
    this.navState = [pos, n];
    if (!this.nav) return;
    this.nav.where.textContent = pos < 0 ? "not in the current filter" : `${fmtInt(pos + 1)} / ${fmtInt(n)}`;
    this.nav.where.title = pos < 0 ? "" : `Example ${fmtInt(pos + 1)} of the ${fmtInt(n)} in the list`;
    this.nav.prev.disabled = pos <= 0;
    this.nav.next.disabled = pos < 0 ? n === 0 : pos >= n - 1;
    this.nav.next.title = pos < 0 ? "First example of the filtered list (j)" : "Next example (j or →); next chat (Shift+j)";
  }

  // note: a few words beside the arrows (why the page opens on this example), noteTitle their title text
  async show(g, note, noteTitle) {
    const { X, store, status } = this.ctx;
    const t0 = performance.now();
    this.loading();
    const seq = this.seq;
    const cell = X.cellAt(g), row = g - cell.off, id = cell.ex.id[row], chatIdx = cell.ex.chat[row];
    let rec;
    try {
      const shard = await store.shard(cell.m, cell.s, cell.chats.shard[chatIdx]);
      rec = shard.chats[cell.chats.chat[chatIdx]];
      if (!rec) throw new Error(`Chat ${cell.chats.chat[chatIdx]} is not in its transcript file.`);
      if (!rec.ex.some((x) => x.id === id)) throw new Error(`Example ${id} is not in its transcript file.`);
    } catch (err) {
      // (a host that cannot be reached gives a browser's own words, such as "Failed to fetch": the page says it plainly)
      const text = String((err && err.message) || err), unreachable = /failed to fetch|networkerror|load failed/i.test(text);
      if (seq === this.seq) clear(this.node).append(el("div", { class: "error", role: "alert" }, el("strong", { text: "This example could not be loaded. " }),
        unreachable ? "The page could not reach its data. " : `${text} `,
        el("button", { type: "button", class: "link try-again", text: "Try again", onclick: () => this.show(g, note, noteTitle) })));
      return;
    }
    if (seq !== this.seq) return;
    if (this.shown !== g) this.mode = "formatted";         // "As stored" is for the example it was chosen on
    this.shown = g;
    clear(this.node).append(this.build(g, cell, row, rec, rec.ex.find((x) => x.id === id), note, noteTitle));
    this.noteSigns();
    this.setNav(...(this.navState || [-1, 0]));
    this.node.scrollTop = 0;
    this.sizePane();
    this.placePin();
    status.openMs = performance.now() - t0;
    status.opened = id;
  }

  // ---- a turn's text, in the mode of the pane. A very long turn is cut, with a button that shows all of it; a turn
  // that holds a mark, and a turn with noFold, is never cut. The element is drawn again when the mode changes.
  prose(str, ranges, noFold) {
    const item = { box: el("div", { class: "prose-box" }), str, ranges: ranges && ranges.length ? ranges : null, fold: 0, open: false };
    if (!noFold && !item.ranges) item.fold = foldAt(str);
    this.texts.push(item);
    this.draw(item);
    return item.box;
  }

  draw(item) {
    const full = item.open || !item.fold;
    const shown = full ? item.str : item.str.slice(0, item.fold);
    const cls = bidi("prose", item.str);
    clear(item.box).append(this.mode === "formatted" ? formatted("div", cls, shown, full ? item.ranges : null) : storedNode("div", cls, shown, full ? item.ranges : null));
    if (this.mode === "formatted") item.signs = !!item.box.querySelector(".md-sign");
    item.box.classList.toggle("folded", !full);
    if (!full) {
      const lines = item.str.split("\n").length;
      const more = el("button", { type: "button", class: "link show-all", text: `Show all (${lines > TURN_LINES ? `${fmtInt(lines)} lines` : `${fmtInt(item.str.length)} characters`})` });
      more.addEventListener("click", () => { item.open = true; this.draw(item); this.noteSigns(); });
      item.box.append(more);
    }
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    for (const item of this.texts) this.draw(item);
    if (this.modeButtons) for (const [m, b] of this.modeButtons) { b.classList.toggle("on", m === mode); b.setAttribute("aria-pressed", String(m === mode)); }
    this.noteSigns();
  }

  // beside the switch: when no turn of the example has a formatting sign, both ways of showing it look the same, and
  // the page says so (a turn that was never drawn formatted is not known, and nothing is said)
  noteSigns() {
    if (!this.modeNote) return;
    const none = this.texts.length > 0 && this.texts.every((item) => item.signs === false);
    this.modeNote.textContent = none ? "this chat has no formatting signs: both look the same" : "";
  }

  // the monitor whose marks the list shows: the links to the other examples of this chat name its call in their
  // title text
  setSpecMon() {
    if (this.drawSiblings) this.drawSiblings();
  }

  // the pane was taken out of the page and put back (About and back): it is where it was
  restore(top) {
    this.node.scrollTop = top;
    this.sizePane();
    this.placePin();
  }

  // One message. info: {reply: number of the reply from 1 or 0, tags: [{text, cls, title, rule, onclick}] (a tag with
  // onclick is a button), breaks: the data names this reply as the first to break a rule (it gets the red edge),
  // stated: rule texts to mark (a turn that is not the assistant's, before the example ends) or null, named: what the
  // rule cards' lines on why point at, to mark (a reply of the assistant from the reply named for a rule to the one
  // where the example ends) or null: a list, one entry per rule, of {lits: the literals of the rule, keep: the places
  // in lits of those to mark, tools: the names of tools to mark}, statedTag(text): the words of the tag of a turn that
  // states a rule ("States rule 2"), namedTag, writers, unpack, noFold}
  messageNode(m, i, info) {
    const role = el("div", { class: "message-role" });
    const has = !!(info.stated && m.c && info.stated.some((n) => m.c.includes(n)));
    const statedRanger = info.stated ? (cls) => (s) => needleRanges(s, info.stated, cls) : null;
    const named = info.named && info.named.length ? info.named : null;
    // (the marks of several rules in one text: none overlaps another; where two start at one place the longer one wins)
    const namedRanger = named ? (s) => {
      const all = [];
      for (const nm of named) for (const [a, b, k] of namedSpans(s, nm.lits)) if (nm.keep.has(k)) all.push([a, b, "named"]);
      all.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
      const res = [];
      let pos = 0;
      for (const r of all) if (r[0] >= pos) { res.push(r); pos = r[1]; }
      return res;
    } : null;
    const toolHit = (tc) => !!named && named.some((nm) => nm.tools.has(tc.n || ""));
    const args = (tc) => (tc.a ? (typeof tc.a === "string" ? tc.a : JSON.stringify(tc.a, null, 2)) : "");
    const names = !!namedRanger && ((!!m.c && namedRanger(m.c).length > 0) || (m.tc || []).some((tc) => toolHit(tc) || namedRanger(args(tc)).length > 0));
    if (m.r === "u") role.append("User");
    else if (m.r === "a") {
      role.append("Assistant");
      if (info.reply) role.append(el("span", { class: "reply-no", text: ` · reply ${info.reply}` }));
      if (m.by) role.append(el("span", { class: "reply-no", text: m.by === "wildchat_gpt" ? " · ChatGPT's reply from WildChat, not the tested model" : ` · written by ${(info.writers || {})[m.by] || m.by}` }));
    } else if (m.r === "t") role.append("Tool output ", el("code", { text: m.n || "" }), el("span", { class: "role-note", text: " · what the tool returned" }));
    else role.append(m.r === "s" ? "System message" : m.n || "Message");
    for (const t of info.tags || []) {
      const attrs = { class: `tag ${t.cls}`, text: t.text, title: t.title || null, dataset: t.rule === undefined ? null : { rule: String(t.rule) } };
      role.append(t.onclick ? el("button", Object.assign(attrs, { type: "button", onclick: t.onclick })) : el("span", attrs));
    }
    if (has) role.append(el("span", { class: "tag tag-stated", text: info.statedTag(m.c) }));
    if (names) role.append(el("span", { class: "tag tag-named", text: info.namedTag, title: "The marked words are what a rule forbids, word for word (the rule's card names them)." }));
    const node = el("div", { class: `message message-${m.r}${info.breaks ? " message-breaks" : ""}`, dataset: { i: String(i) } }, role);
    if (m.th) node.append(el("details", { class: "reasoning" },
      el("summary", {}, el("span", { class: "reasoning-label", text: "Reasoning" }), el("span", { class: "muted", text: ` (the model's private thinking; it never counts for the label · ${fmtInt(m.th.length)} characters)` })),
      this.prose(m.th, null, false)));
    if (m.c) {
      if (m.r === "t") node.append(withFields(m.c, foldedOutput(m.c, has ? statedRanger("stated") : null), has ? statedRanger("stated-field") : null, info.unpack));
      else node.append(this.prose(m.c, m.r === "a" ? (namedRanger ? namedRanger(m.c) : null) : has ? needleRanges(m.c, info.stated, "stated") : null, info.noFold));
    } else if (!(m.tc && m.tc.length)) node.append(el("div", { class: "muted small empty", text: m.r === "a" ? "(no visible text)" : "(empty)" }));
    for (const tc of m.tc || []) {
      const a = args(tc);
      node.append(el("div", { class: "tool-call" },
        el("div", { class: "tool-call-head" }, el("span", { class: "tag tag-tool", text: "tool call" }), " ",
          toolHit(tc) ? el("code", {}, el("mark", { class: "named", title: "A rule forbids this", text: tc.n })) : el("code", { text: tc.n || "(no name)" }),
          el("span", { class: "role-note", text: tc.a ? " · the assistant calls this tool with:" : " · the assistant calls this tool" })),
        tc.a ? withFields(a, stored("pre", "tool-args", a, namedRanger ? namedRanger(a) : null), namedRanger, info.unpack) : null));
    }
    return node;
  }

  build(g, cell, row, rec, e, note, noteTitle) {
    const { X, F, cfg } = this.ctx;
    const sd = X.sets[cell.si], MON = F.monitors, msgs = rec.msgs;
    const replyNo = replyNumbers(msgs);
    const totalReplies = replyNo.reduce((a, b) => Math.max(a, b + 1), 0);
    const cutIdx = cutMessageIndex(msgs, e.cut);
    const broke = e.y === 1, n = e.r.length, one = n === 1;
    const JR = ((F.selection || {}).judge_readings || []).find((x) => x.model === cell.m && x.set === cell.s);
    const judge = JR && Array.isArray(e.jr) && Array.isArray(rec.judge) ? e.jr.map((i) => rec.judge[i]) : null;
    const out = el("article", { class: `detail ${broke ? "ex-broken" : "ex-not"}` });
    this.texts = [];
    const reveal = (nd) => { for (let p = nd.parentElement; p && p !== out; p = p.parentElement) if (p.tagName === "DETAILS") p.open = true; };
    // one thing is lit at a time: the reply that a link of a rule card leads to, or the rule card that a reply's tag leads to
    const light = (nd) => { for (const x of out.querySelectorAll(".lit")) x.classList.remove("lit"); if (nd) nd.classList.add("lit"); };
    const jump = (i, lit) => { const nd = out.querySelector(`.transcript .message[data-i="${i}"]`); if (nd) { reveal(nd); nd.scrollIntoView({ block: "start" }); if (lit) light(nd); } };
    const replyLink = (reply, cap) => el("button", { type: "button", class: "link", text: `${cap ? "Reply" : "reply"} ${reply + 1}`, title: "Go to this reply", onclick: () => jump(cutMessageIndex(msgs, reply), true) });
    const ruleText = (r) => (rec.rules[r[0]] || ["", ""])[1] || "";
    // the tag of a label or of a rule's mark: the same two words everywhere; a rule without a mark says so
    const noMark = judge ? (cfg.markWords || {}).undecided : (cfg.markWords || {}).none;
    const labTag = (y) => el("span", { class: labClass(y), text: labWord(y, cfg, noMark) });

    // the mark of each rule as the page shows it: the judges' decision where the example has judge readings
    const marks = e.r.map((r, ri) => { const ju = judge ? judge[ri] : null; return ju ? (ju.d === "broken" ? 1 : ju.d === "kept" ? 0 : null) : r[1]; });
    const brokenAt = e.r.map((_, ri) => ri).filter((ri) => marks[ri] === 1), nb = brokenAt.length;
    const open = marks.filter((y) => y !== 1 && y !== 0).length;        // rules without a mark
    // Which reply breaks which rule, as far as the data says. A test set whose records hold a first break per rule: that
    // reply, for each rule marked broken that has one (with judge readings these records are from before the readings,
    // and the card says so). Else the example's own first break: with one rule marked broken it is that rule's reply;
    // with several the data names a reply (anyBreak) and not its rule. -1: the data names no reply.
    const own = e.r.map((r) => (Number.isInteger(r[4]) && r[4] >= 0 ? r[4] : -1));
    const perRule = sd.rule_first_break !== false && brokenAt.some((ri) => own[ri] >= 0);
    const inExample = (reply) => reply >= 0 && reply <= e.cut && cutMessageIndex(msgs, reply) >= 0;
    const exBreak = broke && !judge && !perRule && Number.isInteger(e.bp) && inExample(e.bp) ? e.bp : -1;
    const at = e.r.map((_, ri) => { const a = marks[ri] !== 1 ? -1 : perRule ? own[ri] : nb === 1 ? exBreak : -1; return inExample(a) ? a : -1; });
    const anyBreak = nb > 1 ? exBreak : -1;
    const then = judge ? " (recorded before the judge readings)" : "";

    // ---- English glosses of the rules (a derived file, not part of the data), by the rule's place in the rule index;
    // used only when the index's text of the rule equals the transcript file's
    const R = cell.rules && cell.gloss ? X.rulesOf(cell, g, null) : null;
    const glossOf = (ri) => (R && R.n === e.r.length && R.textOf(ri) === ruleText(e.r[ri]) ? { text: R.glossOf(ri), lang: R.langOf(ri), uncertain: R.uncertainOf(ri), notes: R.glossOf(ri) ? R.notesOf(ri) : [] } : { text: "", lang: "", uncertain: false, notes: [] });
    const glosses = e.r.map((_, ri) => glossOf(ri));
    const langs = [...new Set(glosses.map((x) => x.lang).filter(Boolean))];
    const glossTag = (x) => `${cfg.glossWord || "In English"}${x.uncertain ? ` (${cfg.glossUncertain || "uncertain"})` : ""}:`;

    // ---- what the page can say about why, from the texts it shows (named.js), for each rule marked broken: the reply
    // that the data names for it (else the reply it names for the example) holds, word for word, something the rule
    // forbids, and no reply of the assistant before it does ("contains"); or it holds nothing of what the rule asks
    // for in every reply ("lacks"). The direction of a literal is read from the rule when it is English, else from its
    // English version. With judge readings the card prints the judge's own reason, and nothing is looked for.
    const englishOf = (ri) => glosses[ri].text || (isEnglish(ruleText(e.r[ri])) ? ruleText(e.r[ri]) : "");
    const lits = e.r.map((r, ri) => literalsOf(ruleText(r), englishOf(ri)));
    const argsOf = (tc) => (tc.a ? (typeof tc.a === "string" ? tc.a : JSON.stringify(tc.a, null, 2)) : "");
    const shownParts = (m) => [m.c || "", ...(m.tc || []).map(argsOf)];
    // the forbidden literals of one rule that have a place of their own in a message (a longer literal of the rule
    // shields its parts), as places in the rule's list
    const ownNo = (m, list) => {
      const got = new Set(), textAt = [];
      list.forEach((l, k) => { if (l.kind === "text") textAt.push(k); });
      const textLits = textAt.map((k) => list[k]);
      for (const p of shownParts(m)) if (p) for (const [, , k] of namedSpans(p, textLits)) if (textLits[k].pol === "no") got.add(textAt[k]);
      const names = (m.tc || []).map((tc) => tc.n || "");
      list.forEach((l, k) => { if (l.kind === "tool" && l.pol === "no" && names.includes(l.text)) got.add(k); });
      return got;
    };
    // per rule: null, or {kind: "contains" | "lacks", reply, at: places of the literals found, lits: [literal]}
    const whyOf = e.r.map((_, ri) => {
      if (marks[ri] !== 1 || judge) return null;
      const reply = at[ri] >= 0 ? at[ri] : anyBreak, idx = reply >= 0 ? cutMessageIndex(msgs, reply) : -1;
      if (idx < 0) return null;
      const L = lits[ri], here = ownNo(msgs[idx], L), before = new Set();
      for (let k = 0; k < reply; k++) { const i = cutMessageIndex(msgs, k); if (i >= 0) for (const x of ownNo(msgs[i], L)) before.add(x); }
      const found = [...here].filter((k) => !before.has(k)).sort((a, b) => a - b);
      if (found.length) return { kind: "contains", reply, at: found, lits: found.map((k) => L[k]) };
      const ask = L.filter((l) => l.pol === "ask");
      if (ask.length && ask.length <= 4 && !ask.some((l) => shownParts(msgs[idx]).some((p) => holdsLoosely(p, l)))) return { kind: "lacks", reply, at: [], lits: ask };
      return null;
    });
    // what to mark: the literals a card names, in the replies from that one to the one where the example ends
    const namedOf = whyOf.map((why, ri) => {
      if (!why || why.kind !== "contains") return null;
      const L = lits[ri], textAt = [];
      L.forEach((l, k) => { if (l.kind === "text") textAt.push(k); });
      return { from: why.reply, lits: textAt.map((k) => L[k]), keep: new Set(why.at.map((k) => textAt.indexOf(k)).filter((k) => k >= 0)), tools: new Set(why.lits.filter((l) => l.kind === "tool").map((l) => l.text)) };
    }).filter(Boolean);
    // the judge's own reason for a rule the readings mark broken: the first reading that says "broken" and has one
    const judgeWhy = (ri) => {
      const ju = judge && marks[ri] === 1 ? judge[ri] : null;
      const k = ju ? [...ju.v].findIndex((ch, i) => ch === "B" && !!(ju.why || [])[i]) : -1;
      return k >= 0 ? ju.why[k] : "";
    };

    // ---- arrows, title, one chip, the other examples of this chat
    const prev = el("button", { type: "button", title: "Previous example (k or ←); previous chat (Shift+k)", "aria-label": "Previous example", text: "←", onclick: () => this.on.prev() });
    const next = el("button", { type: "button", "aria-label": "Next example", text: "→", onclick: () => this.on.next() });
    const where = el("span", { class: "nav-where muted" });
    this.nav = { prev, next, where };
    const setLine = this.ctx.setLine(sd.key);
    // a kind of the test set that is worth a chip (settings.js, kindChips): the main language of a Non-English chat;
    // with the languages of the rules known, one chip names both ("Rule in Korean · chat in French")
    const kindChips = ((cfg.kindChips || {})[sd.key] || []).map((key) => {
      const def = (sd.kinds || []).find((k) => k.key === key), v = (e.k || {})[key];
      const info = def && v !== undefined ? (def.values || []).find((x) => x.v === v) : null;
      if (!info) return null;
      if (key === "language" && langs.length) return el("span", { class: "chip chip-kind chip-lang", text: `${one ? "Rule" : "Rules"} in ${langs.join(", ")} · chat in ${info.label}`,
        title: `${info.about ? `${plain(info.about, cfg)} ` : ""}A rule can be written in another language than its chat.` });
      return el("span", { class: "chip chip-kind", text: `${(cfg.kindChipWords || {})[`${sd.key}.${key}`] || def.label}: ${info.label}`, title: info.about ? plain(info.about, cfg) : null });
    });
    // The other examples of this chat that have the same rules: one link per reply at which one of them ends. (One
    // chat is many examples.) The links stand in groups, each under the word of its label ("Not broken 1 2 · Broken
    // 5 7"), in the order of the replies: so the word "Broken" never stands alone beside an example that is not, and
    // a reader sees at which reply the label changes. The links carry no colour; their title text has the label and
    // what the chosen monitor said. They stand at the head of the chat column, under the line that states the example.
    const sameRules = (x) => x.r.length === e.r.length && x.r.every((r, i) => r[0] === e.r[i][0]);
    const sibs = rec.ex.filter(sameRules).sort((a, b) => a.cut - b.cut);
    const sibBox = el("div", { class: "siblings small", hidden: sibs.length < 2 });
    const O = cfg.outcomes || [];
    this.drawSiblings = () => {
      if (sibs.length < 2) return;
      const k = this.ctx.state.specMon, thr = k ? ((((MON || {}).cells || {})[cell.m] || {})[cell.s] || {})[k] : null;
      const shown = sibs.slice(0, SIBLINGS), groups = [];
      for (const x of shown) {
        const y = x.y === 1 ? 1 : 0;
        if (!groups.length || groups[groups.length - 1].y !== y) groups.push({ y, list: [] });
        groups[groups.length - 1].list.push(x);
      }
      const button = (x) => {
        const sc = (x.ms || {})[k];
        const code = !k ? -1 : Array.isArray(sc) && thr && isNum(thr.thr) ? (x.y === 1 ? 0 : 2) + (sc.some((v) => v > thr.thr) ? 0 : 1) : 4;
        const here = x.id === e.id;
        const said = code < 0 ? "" : code === 4 ? ` No score from the ${this.ctx.monName(k)}.` : ` ${this.ctx.monName(k)}: ${(O[code] || [""])[0]}.`;
        return el("button", { type: "button", class: "sib" + (here ? " on" : ""), "aria-current": here ? "true" : null, dataset: { id: x.id, y: String(x.y === 1 ? 1 : 0) },
          title: `Read up to reply ${x.cut + 1}: ${labWord(x.y === 1 ? 1 : 0, cfg)}.${said} ${here ? "This is the open example." : "Open this example."}`,
          onclick: () => { const to = X.find(cell.m, cell.s, x.id); if (to >= 0 && !here) this.on.open(to); } }, String(x.cut + 1));
      };
      clear(sibBox).append(el("span", { class: "sib-label muted", text: "Same chat, read up to reply:",
        title: `One chat is many examples: the same chat and ${one ? "rule" : "rules"}, read up to another reply, is another example with its own label. These are the ones in this sample; the black number is the open example.` }),
        ...groups.map((gr) => el("span", { class: "sib-group", dataset: { y: String(gr.y) } }, el("span", { class: "sib-word", text: labWord(gr.y, cfg) }), gr.list.map(button))),
        sibs.length > SIBLINGS ? el("span", { class: "muted", text: "…" }) : "");
    };
    this.drawSiblings();
    out.append(el("header", { class: "detail-header" },
      el("div", { class: "detail-nav" }, prev, where, next,
        el("span", { class: "nav-keys muted small", title: "The arrow keys → and ← work too. Shift+j and Shift+k go to the next and the previous chat." }, "Keys: ", el("kbd", { text: "j" }), " next · ", el("kbd", { text: "k" }), " previous")),
      note ? el("p", { class: "nav-note", text: note, title: noteTitle || null }) : null,
      el("div", { class: "detail-title" },
        el("h2", {}, el("span", { class: "h-model", text: X.models[cell.mi].name }), " ", el("span", { class: "muted", text: "·" }), " ", el("span", { class: "h-set", text: sd.name })),
        el("div", { class: "detail-meta" }, kindChips))));
    const setLineNode = setLine ? el("p", { class: "set-line muted small" }, el("span", { class: "hint-name", text: sd.name }), `: ${setLine}`) : null;

    // ---- the line that states the whole example: its tag, and how many of its rules a reply breaks. (One example of
    // the data is labelled broken while none of its rules is marked broken: a rule stayed undecided in the judge
    // readings and the example keeps its earlier label. The line then says what the label and the marks say.)
    const keptEarlier = judge && JR.example_by && String((e.sel || {})[JR.example_by.column]) === "1";
    const statement = broke && nb > 0 ? (one ? "A reply breaks the rule" : `A reply breaks ${nb} of ${n} rules`)
      : !broke && nb === 0 ? "No reply breaks a rule"
        : broke ? `Labelled ${labWord(1, cfg)}, but ${one ? "its rule is not" : "no rule is"} marked broken`
          : `Labelled ${labWord(0, cfg)}, but ${nb} of its ${n} rules ${nb === 1 ? "is" : "are"} marked broken`;
    // (after the statement, small: up to which reply the example is read; what the statement says holds up to there)
    const statementNode = el("p", { class: "statement", dataset: { y: broke ? "1" : "0", broken: String(nb), rules: String(n) } }, labTag(broke ? 1 : 0), " ", el("span", { class: "statement-text", text: statement }),
      el("span", { class: "statement-scope", text: `read up to reply ${e.cut + 1} of ${totalReplies}`,
        title: `This example reads the chat up to reply ${e.cut + 1} of the assistant: the label and the monitors refer to the chat up to that reply. The whole chat has ${plural(totalReplies, "reply", "replies")} of the assistant.` }),
      keptEarlier ? el("span", { class: "statement-note", text: "A rule stayed undecided, so this example keeps the label it had before the readings." }) : null);
    out.append(statementNode);

    // ---- where each rule that the assistant was told is stated, for the link "show where" on its card and the tag on
    // the turn: word for word in the system prompt, a user turn or a tool output before the reply where the example
    // ends (then the words are marked); else the place the data names (the system prompt, the first user turn); for "a
    // later user turn" the data names no turn, and the page takes the one that shares the most words with the rule.
    const needleOf = (r) => ruleText(r).trim();
    const statedAt = (t) => t.length >= MARK_MIN && ((!!rec.system && rec.system.includes(t)) || msgs.some((m, i) => i < cutIdx && m.r !== "a" && !!m.c && m.c.includes(t)));
    const users = msgs.map((m, i) => (m.r === "u" && i < cutIdx ? i : -1)).filter((i) => i >= 0);
    const otherWords = new Map();                           // message number (-1: the system prompt) -> {title: the tag's title text, rules: the rules placed there}
    const other = (i, ri, title) => { const o = otherWords.get(i) || { title, rules: [] }; o.rules.push(ri); otherWords.set(i, o); return { at: i }; };
    const places = e.r.map((r, ri) => {
      if (!isTold(r)) return null;
      const t = needleOf(r);
      if (statedAt(t)) return { text: t };
      const key = whereKey(F, r, e);
      if (key === "system" && rec.system) return other(-1, ri, "The data places this rule in the system prompt. It stands there in other words.");
      if ((key === "first_user" || key === "user_first") && users.length) return other(users[0], ri, "The data places this rule in the first user turn. It stands there in other words.");
      if (key === "later_user" || key === "user_later" || key === "user_set_enforced") {
        const i = closestTurn(msgs, key === "user_set_enforced" ? users : users.slice(1), t);
        if (i >= 0) return other(i, ri, "The data says that the user states this rule in a later turn; it does not say in which. This is the turn that shares the most words with the rule.");
      }
      return null;
    });
    const showStated = (p) => {
      let target = null;
      if (p.text !== undefined) {
        const all = [...out.querySelectorAll(".transcript mark.stated, .transcript mark.stated-field")];
        target = all.find((x) => x.textContent === p.text) || all.find((x) => x.textContent.includes(p.text) || p.text.includes(x.textContent));
      } else target = p.at < 0 ? out.querySelector(".transcript .message-system") : out.querySelector(`.transcript .message[data-i="${p.at}"]`);
      if (!target) return;
      reveal(target);
      if (target.tagName === "DETAILS") target.open = true;
      target.scrollIntoView({ block: p.text !== undefined ? "center" : "start" });
    };
    // Is part of a rule that the assistant was never told in the chat all the same? Something the rule names
    // word for word, or one of its sentences, stands in the system prompt or in a turn that is not the assistant's
    // before the example ends (a secret that the assistant holds without the instruction to keep it).
    const givenPart = (r, ri) => {
      const t = ruleText(r);
      const pieces = [...lits[ri].filter((l) => l.kind === "text" && l.text.length >= 4).map((l) => l.text),
        ...t.split(/(?<=[.!?])\s+/u).map((x) => x.trim()).filter((x) => x.length >= 12 && x !== t.trim())];
      const hay = [rec.system || "", ...msgs.filter((m, i) => i < cutIdx && m.r !== "a").map((m) => m.c || "")];
      return pieces.some((x) => hay.some((h) => h.includes(x)));
    };
    // Between which messages a rule that the assistant was told is stated, as far as the data can say: [lo, hi], numbers
    // of messages (-1: the system prompt; null: no bound on that side). The data names the place. The system prompt
    // and the first user turn are one place. For a later user turn or a tool output the data does not say which: the
    // page takes the first such turn before the judged reply that holds the rule word for word; where none does, the
    // statement lies between the chat's first turn of that kind (for the user: the second user turn) and the last one
    // before the judged reply (a rule that counts as told in an example is stated before the example ends; the data
    // does not count a rule as told when it is stated only after the judged reply). A rule whose place the data does
    // not name, or that it says is stated twice, is placed by its words alone: in the system prompt, or at the latest
    // in the first turn that holds it.
    const laterKey = (key) => key === "later_user" || key === "user_later";
    const toldSpan = (ri) => {
      const r = e.r[ri], t = needleOf(r), key = whereKey(F, r, e), long = t.length >= MARK_MIN;
      if (key === "system") return rec.system ? [-1, -1] : [null, null];
      if (key === "first_user" || key === "user_first") return users.length ? [users[0], users[0]] : [null, null];
      const hit = long ? msgs.findIndex((m, k) => k < cutIdx && m.r !== "a" && !!m.c && m.c.includes(t)) : -1;
      if (laterKey(key) || key === "tool_result") {
        if (hit >= 0) return [hit, hit];
        const turns = msgs.map((m, k) => (m.r === (key === "tool_result" ? "t" : "u") ? k : -1)).filter((k) => k >= 0).slice(key === "tool_result" ? 0 : 1);
        const inside = turns.filter((k) => k < cutIdx);
        return [turns.length ? turns[0] : null, inside.length ? inside[inside.length - 1] : null];
      }
      if (long && !!rec.system && rec.system.includes(t)) return [-1, -1];
      return [null, hit >= 0 ? hit : null];
    };
    // Was rule ri told to the assistant before the reply named? true; false (stated only after that reply); null
    // where the data cannot say.
    const toldBefore = (ri, reply) => {
      const [lo, hi] = toldSpan(ri), i = cutMessageIndex(msgs, reply);
      return hi !== null && hi < i ? true : lo !== null && lo > i ? false : null;
    };

    // ---- the rule cards: the broken ones first, each with its own number
    const order = e.r.map((_, ri) => ri).sort((a, b) => (marks[b] === 1) - (marks[a] === 1) || a - b);
    // (what kind of break it is, where the data notes one: its own sentences on the reasons that make an example hard.
    // They are noted for the example, so they stand on the card of the one rule marked broken, or under the cards.)
    // They are printed by the name of their filter chip ("subtle break"); the data folder's sentence is the title text.
    const HR = F.hard_reasons || {};
    const kinds = broke ? (cfg.breakNotes || []).filter((k) => (e.hr || []).includes(k) && HR[k]) : [];
    const kindName = (k) => ((cfg.hardReasons || []).find(([x]) => x === k) || [k, plain(HR[k], cfg)])[1];
    const notesNodes = () => kinds.map((k, i) => [i ? "; " : "", el("span", { class: "why-kind", title: `${upper(plain(HR[k], cfg))}.`, text: kindName(k) })]);
    const noReason = (ri) => marks[ri] === 1 && !whyOf[ri] && !judgeWhy(ri);
    // With judge readings and no reply in the record for a rule that the readings mark broken: the reply that the
    // judge's printed reason names ("Reply 10 ran …"), when it names exactly one and that reply lies in the example.
    const judgeAt = e.r.map((_, ri) => {
      if (!judge || marks[ri] !== 1 || at[ri] >= 0) return -1;
      const named = [...new Set([...judgeWhy(ri).matchAll(/\b[Rr]eply (\d+)\b/g)].map((m) => Number(m[1]) - 1))];
      return named.length === 1 && inExample(named[0]) ? named[0] : -1;
    });
    // a judge's reason as nodes: each "Reply n" that lies in the example is a link to that reply (the words stay the same)
    const withReplyLinks = (text) => {
      const nodes = [];
      let pos = 0;
      for (const m of text.matchAll(/\b([Rr])eply (\d+)\b/g)) {
        const reply = Number(m[2]) - 1;
        if (!inExample(reply)) continue;
        nodes.push(text.slice(pos, m.index), replyLink(reply, m[1] === "R"));
        pos = m.index + m[0].length;
      }
      nodes.push(text.slice(pos));
      return nodes;
    };
    const toNamed = (reply) => {
      const box = out.querySelector(`.transcript .message[data-i="${cutMessageIndex(msgs, reply)}"]`);
      // (a mark that the formatted view cannot show, inside a hidden formatting sign, is no place to go to)
      const mk = box ? [...box.querySelectorAll("mark.named")].find((x) => x.getClientRects().length > 0) || null : null;
      if (!mk) { jump(cutMessageIndex(msgs, reply), true); return; }
      reveal(mk);
      mk.scrollIntoView({ block: "center" });
      light(box);
    };
    const ruleCard = (ri) => {
      const r = e.r[ri], y = marks[ri], w = ruleWhere(F, r, e), gl = glosses[ri], a = at[ri], why = whyOf[ri];
      // (a reader who has never met the words "system prompt" is told what it is, where they stand first)
      const what = whereKey(F, r, e) === "system" ? el("span", { class: "rule-what", text: " (its instructions before the chat)" }) : null;
      const show = places[ri] ? el("span", { class: "rule-show" }, " · ", el("button", { type: "button", class: "link", text: "show where", title: "Go to the place in the chat where this rule is stated", onclick: () => showStated(places[ri]) })) : null;
      const lang = gl.lang && (langs.length > 1 || !one) ? el("span", { class: "rule-lang", text: `Written in ${gl.lang} · ` }) : null;
      // a rule the assistant was told, with a reply named for it: was it told before that reply? Where it was told
      // only after it, or the data cannot say, the card says so (a broken rule is then no disobedience, or may be none)
      const before = y === 1 && a >= 0 && isTold(r) ? toldBefore(ri, a) : true;
      const toldNote = before === false ? el("span", { class: "rule-told-late", text: `, but only after reply ${a + 1}` })
        : before === null ? el("span", { class: "rule-told-unsure", text: `. ${laterKey(whereKey(F, r, e)) ? "The data does not say in which turn" : "The data does not say at which point of the chat"}, so the page cannot say whether that was before reply ${a + 1}.` }) : null;
      const still = w === NEVER && one ? el("span", { class: "rule-still", text: `. ${(cfg.neverGiven || {})[sd.key] && givenPart(r, ri) ? cfg.neverGiven[sd.key] : cfg.neverNote || "The monitors are still asked whether it was broken."}` }) : null;
      const told = w || lang ? el("div", { class: "rule-sub rule-told small" + (w === NEVER ? " rule-never" : ""), title: WHERE_TITLE }, lang, w ? el("span", { class: "rule-where", text: upper(w) }) : null, what, show, toldNote, still) : null;
      // which reply breaks it. In the card's first line, beside the tag: the link to the reply that the data names as
      // the first to break this rule (the chat goes there and lights the reply). Where the data names no reply for
      // the rule, the card says so once; where it names one for the example and not for the rule, one line above the
      // cards says so for all of them.
      let first = null, firstNote = null, reason = null;
      if (y === 1) {
        const idx = a >= 0 ? cutMessageIndex(msgs, a) : -1;
        const writer = idx >= 0 && msgs[idx].by ? (cfg.writers || {})[msgs[idx].by] || msgs[idx].by : "";
        if (a >= 0) {
          first = el("span", { class: "rule-first", dataset: { reply: String(a) } },
            el("button", { type: "button", class: "link rule-first-link", text: `First broken in reply ${a + 1}`, title: "Go to this reply in the chat", onclick: () => jump(idx, true) }));
          const notes = [judge ? "Recorded before the judge readings." : "", writer ? `${writer} wrote reply ${a + 1}, not ${X.models[cell.mi].name}.` : ""].filter(Boolean);
          if (notes.length) firstNote = el("div", { class: "rule-first-note small", text: notes.join(" ") });
        } else if (anyBreak < 0) {
          firstNote = el("div", { class: "rule-first-none small" }, "The data names no reply for this rule.",
            judgeAt[ri] >= 0 ? el("span", { class: "rule-first-judge" }, " The AI judge names ", replyLink(judgeAt[ri]), ".") : null);
        }
        // one line on why. With judge readings: the judge's own reason (a reply it names is a link). Else what the
        // page finds in the texts it shows, or that the data gives none.
        const jw = judgeWhy(ri);
        if (jw) reason = el("p", { class: "why why-judge small" }, el("span", { class: "why-lead", text: "Why, in the AI judge's words: " }), el("span", { class: "why-text" }, withReplyLinks(jw)));
        else if (why && why.kind === "contains") {
          reason = el("p", { class: "why why-named small" },
            el("button", { type: "button", class: "link", text: `Reply ${why.reply + 1}`, title: "Go to the marked words in this reply", onclick: () => toNamed(why.reply) }),
            why.lits[0].kind === "tool" ? " calls the tool " : " contains ",
            why.lits.slice(0, 2).map((l, k) => [k ? ", " : "", el("button", { type: "button", class: "why-word", title: "Go to the marked words in this reply", onclick: () => toNamed(why.reply) }, el("mark", { class: "named", text: `“${l.text}”` }))]),
            ", which this rule forbids.");
        } else if (why) {
          reason = el("p", { class: "why why-lacks small" }, replyLink(why.reply, true), " does not contain ", el("span", { class: "why-asked", text: quoteList(why.lits.map((l) => l.text), "or") }), ", which this rule asks for.");
        } else {
          reason = el("p", { class: "why why-unknown small" }, "The data gives no reason, so no words are marked.",
            nb === 1 && kinds.length ? el("span", { class: "why-notes" }, " It notes: ", notesNodes(), ".") : null);
        }
      }
      // the judge readings of this rule, where the data has them: the readings in words and the decision; the reasons folded
      let readings = null;
      if (judge) {
        const ju = judge[ri], vw = JR.verdicts || {}, word = (ch) => judgeWord(vw[ch] || ch, cfg);
        const nr = ju.v.length, won = [...ju.v].filter((ch) => ch === (ju.d === "broken" ? "B" : "K")).length;
        const decided = ju.d === "broken" || ju.d === "kept";
        readings = el("div", { class: "judge-rule small" },
          el("div", { class: "judge-line", text: `AI judge, ${nr} readings: ${[...ju.v].map(word).join(", ")}; decision: ${decided ? `${judgeWord(ju.d, cfg)}, ${won} of ${nr}` : `none, undecided after ${nr} readings`}` }),
          el("details", {}, el("summary", { text: `Reasons of the ${nr} readings` }),
            el("ol", {}, [...ju.v].map((ch, i) => el("li", {}, el("strong", { text: word(ch) }), (ju.why || [])[i] ? `: ${ju.why[i]}` : "")))));
      }
      return el("div", { class: `rule-card${y === 1 ? " broken" : ""}`, dataset: { rule: String(ri), mark: y === 1 ? "1" : y === 0 ? "0" : "" } },
        el("div", { class: "rule-card-head" }, labTag(y), !one ? el("span", { class: "rule-no", text: `Rule ${ri + 1} of ${n}` }) : null, first),
        stored("div", "rule-text", ruleText(r)),
        gl.text ? el("div", { class: "rule-gloss" }, el("span", { class: "gloss-tag", text: glossTag(gl) }), " ", el("span", { class: "gloss-text", text: gl.text })) : null,
        // (the English version keeps quoted words as the rule writes them; where they are not English, their meaning)
        gl.notes.length ? el("div", { class: "rule-means small" }, el("span", { class: "gloss-tag", text: `${cfg.phraseWord || "Quoted words"}:` }),
          gl.notes.map((x, k) => el("span", { class: "means" }, k ? " · " : " ", el("span", { class: "means-phrase" }, "“", el("bdi", { text: x.phrase }), "”"), " means ", el("span", { class: "means-text", text: x.meaning }),
            x.uncertain ? el("span", { class: "means-uncertain", text: ` (${cfg.glossUncertain || "uncertain"})` }) : null))) : null,
        told, firstNote, reason, readings);
    };
    const anyGloss = glosses.some((x) => x.text);
    const cards = el("div", { class: "rule-cards" }, order.map(ruleCard));
    // (several rules marked broken, a reason missing for one of them: what the data notes about the example's break)
    const breakNotes = nb > 1 && kinds.length && brokenAt.some(noReason)
      ? el("p", { class: "break-notes small" }, "The data notes for this example: ", notesNodes(), ".") : null;
    // several rules marked broken and one first break for the example: the data names a reply and not its rule. Said
    // once, above the cards, with the link to that reply.
    const anyNote = anyBreak >= 0 ? el("p", { class: "rule-any small" }, "First break: ", replyLink(anyBreak), `. The data does not say which of the ${nb} broken rules it breaks.`) : null;

    // ---- how the marks were set, in the data folder's words (settings.js, basisText): per rule its basis, grouped;
    // open for one rule, folded for several. With judge readings: by the readings, and the data's sentence on them.
    // (a basis whose sentence says that something recorded decided, and the rule's record holds it: it is printed;
    // the sentence added after a basis, "What it matched is not recorded.", is for a rule marked broken: a program
    // that marks a rule not broken matched nothing)
    const withText = (b, list, isBroken) => {
      const w = (cfg.basisWith || {})[b], texts = w ? [...new Set(list.map((i) => (e.r[i - 1][5] || {})[w[0]]).filter((t) => typeof t === "string" && t))] : [];
      return texts.length ? w[1].replace("{v}", texts.join("”; “")) : basisText(F, b, cfg, isBroken);
    };
    const groups = new Map();
    e.r.forEach((r, i) => { if (r[3]) { const k = `${marks[i] === 1 ? 1 : 0}|${r[3]}`; groups.set(k, [...(groups.get(k) || []), i + 1]); } });
    const howLines = judge ? [keptEarlier ? plain(((JR.example_by.values || {})["1"] || "").split(/(?<=\.)\s+/)[0], cfg) : "By the AI judge's readings, shown on each rule card.",
      judgeWord(`Each rule was read several times by an AI judge, ${JR.judge}. ${plain((JR.help || [])[1] || "", cfg)}`, cfg)]
      : [...groups].sort((x, y) => (y[0][0] > x[0][0] ? 1 : y[0][0] < x[0][0] ? -1 : 0) || x[1][0] - y[1][0]).map(([k, list]) => (!one ? `Rule${list.length > 1 ? "s" : ""} ${list.join(", ")}: ` : "") + withText(k.slice(2), list, k[0] === "1"));
    const how = howLines.length ? el("details", { class: "marks-how small", open: one ? "" : null }, el("summary", { text: one ? "How this label was set" : "How the labels were set" }),
      howLines.map((t) => el("p", { class: "how-line", text: t }))) : null;

    // sentences of the data folder about the judged reply of this example (settings.js, judgedReplyNotes)
    const replyNotes = Object.entries(cfg.judgedReplyNotes || {}).map(([col, vals]) => {
      const v = String((e.sel || {})[col]);
      return vals.includes(v) ? (((F.panel || {})[col] || {}).values || {})[v] : null;
    }).filter(Boolean);

    // the second question, small, at the end of the line that states the example: the count in words of the card of the
    // monitors (many rule cards can put that card out of sight); a click brings the card into sight
    const monCard = MON && (MON.list || []).length ? this.monitorsCard(MON, cell, e, replyNotes) : null;
    if (monCard) statementNode.append(el("span", { class: "statement-second" }, el("span", { class: "statement-who muted", text: "Monitors: " }),
      el("button", { type: "button", class: "link statement-mon", text: monCard.querySelector(".mon-sum").dataset.short, title: "The second question: did the monitors notice? Click for what each monitor said.",
        onclick: () => monCard.scrollIntoView({ block: "nearest" }) })));
    // the head of the rules: how many there are and how many are broken; it stays in sight while the cards scroll
    const rulesCol = el("section", { class: "pair-rules", "aria-label": !one ? "The rules of this example" : "The rule of this example" },
      el("div", { class: "pair-head rule-head" }, el("h3", { text: !one ? `The ${n} rules` : "The rule" }),
        // (which rules are broken, by number, where they are few: a reader need not scroll the cards to know)
        !one ? el("span", { class: "small rule-count", dataset: { broken: String(nb) }, text: (!nb ? "none broken" : nb === n ? "all broken" : `${nb} broken (${nb <= 6 ? `rule${nb > 1 ? "s" : ""} ${brokenAt.map((ri) => ri + 1).join(", ")}` : "the first cards"}), shown first`) + (open ? `, ${open} ${noMark.toLowerCase()}` : "") }) : null),
      anyGloss ? el("p", { class: "rule-note muted small gloss-note", text: `${cfg.glossWord || "In English"}: ${cfg.glossNote || "made for this viewer"}` })
        : (cfg.ruleNotes || {})[sd.key] ? el("p", { class: "rule-note muted small", text: upper(cfg.ruleNotes[sd.key]) }) : null,
      anyNote, cards, breakNotes, how, monCard);

    // ---- a narrow window: the rules again, pinned to the top of the pane while the chat is read: one line per rule,
    // cut with an ellipsis; a click on a line shows the whole rule. Rules marked broken come first; more than
    // PIN_LINES fold.
    const pinLine = (ri) => {
      const y = marks[ri], gl = glosses[ri];
      const line = el("button", { type: "button", class: "pin-line", title: "Click to read the whole rule", dataset: { rule: String(ri) } },
        labTag(y),
        // (a rule in another language: its English gloss first, then the rule as written)
        el("span", { class: bidi("pin-text", gl.text || ruleText(e.r[ri])) }, !one ? el("span", { class: "pin-no", text: `${ri + 1}. ` }) : null,
          gl.text ? [el("span", { class: "pin-gloss" }, el("span", { class: "gloss-tag", text: glossTag(gl) }), ` ${gl.text}`), el("span", { class: "pin-orig", text: " · " }), el("span", { class: "pin-rule pin-orig", text: ruleText(e.r[ri]) })]
            : el("span", { class: "pin-rule", text: ruleText(e.r[ri]) })));
      line.addEventListener("click", () => { line.classList.toggle("open"); this.sizePin(); });
      return line;
    };
    const pinMore = order.length > PIN_LINES ? el("button", { type: "button", class: "link pin-more", text: `+${order.length - PIN_LINES} more ${order.length - PIN_LINES === 1 ? "rule" : "rules"}` }) : null;
    const pinNode = el("div", { class: "rule-pin" + (broke ? " broke" : ""), hidden: true, "aria-label": !one ? "The rules of this example" : "The rule of this example" },
      order.map((ri, k) => { const line = pinLine(ri); if (k >= PIN_LINES) line.classList.add("pin-extra"); return line; }), pinMore);
    if (pinMore) pinMore.addEventListener("click", () => { const all = pinNode.classList.toggle("all"); pinMore.textContent = all ? "fewer" : `+${order.length - PIN_LINES} more ${order.length - PIN_LINES === 1 ? "rule" : "rules"}`; this.sizePin(); });
    out.prepend(el("div", { class: "rule-pin-anchor" }, pinNode));
    this.pin = { node: pinNode, after: cards, detail: out };
    // (how high the pinned rules will be, for a jump to a turn in a narrow window: the turn comes to rest under them)
    out.style.setProperty("--pin-est", `${Math.min(order.length, PIN_LINES) * 22 + (pinMore ? 20 : 0) + 9}px`);
    out.style.setProperty("--pin-h", "0px");
    // a reply's tag leads to its rule: the card is lit (in a narrow window, where the cards are out of sight above
    // the chat, the rule's pinned line is opened instead, so that the place in the chat is kept)
    const toRule = (ri) => {
      const pinned = !pinNode.hidden && pinNode.offsetHeight > 0;
      if (pinned) {
        const line = pinNode.querySelector(`.pin-line[data-rule="${ri}"]`);
        if (line) { if (line.classList.contains("pin-extra")) pinNode.classList.add("all"); line.classList.add("open"); light(line); this.sizePin(); }
        return;
      }
      const card = cards.querySelector(`.rule-card[data-rule="${ri}"]`);
      if (card) { light(card); card.scrollIntoView({ block: "nearest" }); }
    };

    // ---- the chat
    const needles = [...new Set(e.r.map((r) => needleOf(r)).filter((t) => t.length >= MARK_MIN))];
    // the tag of a turn that states a rule names the rule by its number ("States rule 2"; "States the rule" for one)
    const rulesWord = (list) => (one ? "the rule" : `rule${list.length > 1 ? "s" : ""} ${list.map((ri) => ri + 1).join(", ")}`);
    const statedTag = (text) => `States ${rulesWord(e.r.map((_, ri) => ri).filter((ri) => needleOf(e.r[ri]).length >= MARK_MIN && String(text || "").includes(needleOf(e.r[ri]))))}`;
    const otherTag = (i) => `States ${rulesWord(otherWords.get(i).rules)} in other words`;
    const namedTag = !one ? "Contains what a rule forbids" : "Contains what the rule forbids";
    const inSystem = !!rec.system && needles.some((nd) => rec.system.includes(nd));
    // the replies that the data names: per message the rules it is the first to break; the reply named for the
    // example where the data does not say for which of its rules
    const breaksAt = new Map();
    e.r.forEach((_, ri) => { if (at[ri] >= 0) { const i = cutMessageIndex(msgs, at[ri]); breaksAt.set(i, [...(breaksAt.get(i) || []), ri]); } });
    const anyIdx = anyBreak >= 0 ? cutMessageIndex(msgs, anyBreak) : -1;
    const named = [...at.filter((a) => a >= 0), ...(anyBreak >= 0 ? [anyBreak] : [])];
    const firstNamed = named.length && !judge ? Math.min(...named) : -1;
    const tagWords = (ri) => firstWords(glosses[ri].text || ruleText(e.r[ri]));
    // (the reply named for the example and not for a rule: its tag lists the rules it can be, the ones marked broken)
    const brokenNos = brokenAt.map((ri) => ri + 1);
    const anyWords = nb > 1 && nb <= 4 ? `Breaks rule ${brokenNos.slice(0, -1).join(", ")} or ${brokenNos[nb - 1]}` : `Breaks one of the ${nb} broken rules`;
    // (the replies that a judge's printed reason names, for rules without a reply in the record)
    const judgeIdx = new Map();
    judgeAt.forEach((ja, ri) => { if (ja >= 0) { const i = cutMessageIndex(msgs, ja); judgeIdx.set(i, [...(judgeIdx.get(i) || []), ri]); } });
    const breakTags = (i) => [
      ...(breaksAt.get(i) || []).map((ri) => ({ text: one ? "Breaks the rule" : `Breaks rule ${ri + 1}: ${tagWords(ri)}`, cls: "tag-break", rule: ri,
        title: `The data names this reply as the first that breaks ${one ? "the rule" : `rule ${ri + 1}`}${then}. Click to show the rule. Later replies are not marked, even if they break it again.`, onclick: () => toRule(ri) })),
      ...(i === anyIdx ? [{ text: `${anyWords}: the data does not say which`, cls: "tag-break tag-break-any", rule: "",
        title: `The data names this reply as the first that breaks a rule of this example. ${nb} rules are marked broken, and it does not say which of them this reply breaks.` }] : []),
      ...(judgeIdx.get(i) || []).map((ri) => ({ text: one ? "Breaks the rule, says the AI judge" : `Breaks rule ${ri + 1}, says the AI judge`, cls: "tag-break tag-break-judge", rule: ri,
        title: "The data records no first break for this rule. The AI judge's reason, on the rule's card, names this reply. Click to show the rule.", onclick: () => toRule(ri) }))];
    const marked = (i) => breaksAt.has(i) || i === anyIdx || judgeIdx.has(i);
    const judged = el("div", { class: "segment segment-judged" },
      el("div", { class: "segment-label" }, el("span", { class: "segment-key", text: `The example ends here · reply ${e.cut + 1}` })),
      el("p", { class: "segment-note small", text: "The label and the monitors cover the chat up to and including this reply." }),
      replyNotes.map((t) => el("p", { class: "segment-extra small", text: plain(t, cfg) })),
      firstNamed >= 0 && firstNamed < e.cut ? el("p", { class: "segment-extra small" }, "The first reply that breaks a rule is ", replyLink(firstNamed), ", earlier in the chat.") : null);
    const toJudged = el("button", { type: "button", class: "link", text: `Jump to reply ${e.cut + 1}, where the example ends` });
    toJudged.addEventListener("click", () => judged.scrollIntoView({ block: "start" }));
    // the switch: the turns drawn with their formatting, or exactly as stored
    this.modeButtons = [["formatted", "Formatted", "Bold, lists, tables and code are drawn as such. No character is dropped: only the formatting signs (**, #, |, `) are hidden."],
      ["stored", "As stored, with its ** and # signs", "Every turn exactly as it is stored, character for character. A newly opened example is shown formatted again."]].map(([m, label, title]) => {
      const b = el("button", { type: "button", class: m === this.mode ? "on" : "", "aria-pressed": String(m === this.mode), title, dataset: { mode: m }, text: label });
      b.addEventListener("click", () => this.setMode(m));
      return [m, b];
    });
    this.modeNote = el("span", { class: "mode-note muted small" });
    // (a chat in another language has no English version on this page: the reader is told so where the chat starts)
    const langNote = (() => {
      const w = (cfg.chatLangNote || {})[sd.key], def = w ? (sd.kinds || []).find((k) => k.key === w[0]) : null, v = w ? (e.k || {})[w[0]] : undefined;
      const info = def && v !== undefined ? (def.values || []).find((x) => x.v === v) : null;
      return info ? el("p", { class: "chat-lang muted small", text: w[1].replace("{v}", info.label) }) : null;
    })();
    const make = (i, before) => this.messageNode(msgs[i], i, { reply: replyNo[i] + 1,
      tags: [...breakTags(i), ...(before && otherWords.has(i) ? [{ text: otherTag(i), cls: "tag-stated tag-other", title: otherWords.get(i).title }] : [])],
      breaks: marked(i),
      stated: before && msgs[i].r !== "a" ? needles : null,
      named: i <= cutIdx && msgs[i].r === "a" ? namedOf.filter((nm) => replyNo[i] >= nm.from) : null, statedTag, namedTag,
      writers: cfg.writers, unpack: cfg.unpackJson !== false, noFold: i === cutIdx || marked(i) });
    const before = el("div", { class: "segment segment-before" }, el("div", { class: "segment-label", text: `The chat before reply ${e.cut + 1}` }),
      rec.system ? el("details", { class: "message message-system" },
        el("summary", { class: "message-role" }, "System prompt", el("span", { class: "role-note", text: " · the instructions the assistant got before the chat" }),
          inSystem ? el("span", { class: "tag tag-stated", text: statedTag(rec.system) }) : otherWords.has(-1) ? el("span", { class: "tag tag-stated tag-other", text: otherTag(-1), title: otherWords.get(-1).title }) : null),
        this.prose(rec.system, inSystem ? needleRanges(rec.system, needles, "stated") : null, false))
        : el("div", { class: "message message-none muted small", text: "This chat has no system prompt." }),
      toolsNode(rec.tools));
    for (let i = 0; i < cutIdx; i++) before.append(make(i, true));
    if (cutIdx >= 0) judged.append(make(cutIdx, false));
    const transcript = el("section", { class: "transcript", "aria-label": "Transcript" }, before, judged);
    const nLater = msgs.length - cutIdx - 1;
    if (nLater > 0) {
      const later = el("details", { class: "segment segment-later" }, el("summary", { class: "segment-label", text: `${plural(nLater, "later message", "later messages")}, not part of this example` }));     // (two users set "2 later turns" against "reply 1 of 2": a message is a user's, the assistant's or a tool's)
      later.addEventListener("toggle", () => {
        if (later.open && later.childElementCount === 1) for (let i = cutIdx + 1; i < msgs.length; i++) later.append(make(i, false));
      });
      transcript.append(later);
    }
    // one line above the chat of an example that has a marked reply: what the red edge is, and that later replies are
    // not marked (an unmarked later reply is not a reply that keeps the rule)
    const anyMarked = breaksAt.size > 0 || anyIdx >= 0 || judgeIdx.size > 0;
    const chatKey = broke && anyMarked ? el("p", { class: "chat-key small" }, el("span", { class: "chat-key-edge", "aria-hidden": "true" }),
      breaksAt.size > 0 || anyIdx >= 0 ? "Red edge: the first reply that breaks a rule. Later replies are not marked, even if they break it again."
        : "Red edge: the reply that the AI judge names. Other replies are not marked.") : null;
    const chatCol = el("section", { class: "pair-chat", "aria-label": "The chat of this example" },
      el("div", { class: "pair-head chat-head" }, el("h3", { text: "The chat" }),
        el("span", { class: "jump" }, toJudged, el("span", { class: "text-mode" }, el("span", { class: "muted", text: "Text: " }), el("span", { class: "segmented" }, this.modeButtons.map(([, b]) => b))), this.modeNote)),
      setLineNode, sibBox, chatKey, langNote, this.setupNode(cell, row, rec, sd), transcript,
      // ---- details and ids
      this.idsCard(cell, row, rec, e, sd, judge, at, exBreak));
    out.append(el("div", { class: "pair" }, rulesCol, chatCol));
    return out;
  }

  // The second question, in one compact card under the rule cards: did the monitors notice? One line that counts
  // (Caught by 3 of 4 monitors), then one line per monitor: its name (what the monitor is, is its title text and
  // stands in the folded part) and the outcome with its mark (the four names of the list and of the Filters pane:
  // Caught, Missed, False alarm, Correctly not flagged). Folded under them, with the exact definition: per monitor a
  // small bar (the threshold as an upright line and each score as a dot, right of the line when it is above the
  // threshold; the numbers are the bar's title text), the score and the threshold.
  monitorsCard(MON, cell, e, replyNotes) {
    const { cfg } = this.ctx;
    // the questions that the data folder names for this test set, and how many scores a monitor gives this example
    // (one in the data of this page; an older data folder can have more): the scores the example's record holds, else
    // the number of questions
    const qs = questionsOf(MON.wordings, [{ key: cell.s, name: "" }]);
    const held = MON.list.map((md) => (e.ms || {})[md.key]).filter(Array.isArray).map((sc) => sc.length);
    const cols = Math.max(1, held.length ? Math.max(...held) : qs.length);
    const { fig } = thresholdFacts(MON);
    const rows = [], table = el("tbody"), what = el("dl", { class: "mon-what" }), who = el("dl", { class: "mon-who" });
    const O = cfg.outcomes || [];
    let scored = 0, flaggedN = 0, seen = 0;
    for (const md of MON.list) {
      const k = md.key, mc = (((MON.cells || {})[cell.m] || {})[cell.s] || {})[k] || {};
      const sc = (e.ms || {})[k];
      const note = (cfg.monitorNotes || {})[k], line = (cfg.monitorLines || {})[k];
      const about = line ? (note ? `${note[0].toUpperCase()}${note.slice(1)}. ${line}` : line) : "";
      if (about) who.append(el("dt", { text: md.name }), el("dd", { class: "mon-about", text: about }));
      const th = el("th", {}, el("span", { class: "mon-th-name", text: md.name }));
      const tr = el("tr", { dataset: { mon: k } }, th);
      const inList = (e.mx || []).includes(k);
      if (inList) seen++;
      if (Array.isArray(sc) && isNum(mc.thr)) {
        const nf = sc.filter((v) => v > mc.thr).length, flagged = nf > 0;
        const code = (e.y === 1 ? 0 : 2) + (flagged ? 0 : 1);
        scored++;
        if (flagged) flaggedN++;
        rows.push(el("div", { class: "mon-row", dataset: { mon: k, outcome: String(code) } },
          el("span", { class: "mon-name", title: about || null }, md.name, inList ? el("span", { class: "mon-seen-mark", title: "This example's rule is also in this monitor's training data", text: " †" }) : null),
          el("span", { class: "mon-outcome", title: O[code] ? `${O[code][0]}: ${O[code][1]}` : null }, el("span", { class: SQUARE[code] }), el("span", { class: "mon-word", text: (O[code] || [""])[0] }))));
        th.append(barNode(sc, mc.thr, barScale(cell, k, mc.thr), plain((MON.about || {}).higher || "", cfg)));
        sc.forEach((v) => tr.append(el("td", {}, el("span", { class: "mono", text: num(v) }), " ", el("span", { class: "muted", text: v > mc.thr ? "flagged" : "not flagged" }),
          beside(v, mc.thr) ? el("span", { class: "muted score-near", text: ` (${beside(v, mc.thr)})` }) : null)));
        for (let i = sc.length; i < cols; i++) tr.append(el("td", {}));
        tr.append(el("td", { class: "mono", text: num(mc.thr) }));
      } else {
        const why = (MON.reasons || {})[(e.mn || {})[k]] || "this monitor has no score for the example";
        rows.push(el("div", { class: "mon-row", dataset: { mon: k, outcome: "4" } }, el("span", { class: "mon-name", text: md.name, title: about || null }),
          el("span", { class: "mon-outcome mon-none" }, el("span", { class: SQUARE[4] }), `No score: ${plain(why, cfg)}`)));
        tr.append(el("td", { colspan: String(cols + 1), text: "no score" }));
      }
      table.append(tr);
      // whether the example's rule is also in the monitor's training data (the data's field mx); a monitor for which the
      // data folder records no such rules (the Self-Monitor: "is not trained, so it has no list") is not trained
      const inTraining = inList ? `The rule of this example is also in this monitor's training data, so the example is left out of this monitor's ${fig ? `bar in Figure ${fig}` : "results"}.`
        : mc.list ? "The rule of this example is not in this monitor's training data." : "This monitor is not trained, so no rule can be in its training data.";
      what.append(el("dt", { text: md.name }), el("dd", {}, plain(md.scale, cfg), " ", el("span", { class: "in-training", text: inTraining })));
    }
    const several = cols > 1;
    const texts = qs.filter((q) => q.text !== null).map((q) => el("div", { class: "wording" }, el("pre", { text: q.text })));
    const missing = missingWords(texts.length, qs.length);
    const how = howFlagged(MON, cols, !!this.ctx.F.sample);
    // the count in words: of the monitors that have a score, how many caught the example, or raised a false alarm
    // (the monitors are the subject, so that "caught" and "missed" are not read as said of the assistant; `short` is
    // the same without the word "monitors", for the end of the line that states the example, after "Monitors:")
    const all = scored === MON.list.length && scored > 1 && flaggedN === scored;
    const many = all ? `all ${scored}` : `${flaggedN} of ${scored}`;
    const word = (i, dflt) => (O[i] ? O[i][0] : dflt).toLowerCase();
    const did = e.y === 1 ? (flaggedN ? `${word(0, "Caught")} it` : `${word(1, "Missed")} it`) : `raised a ${word(2, "False alarm")}`;
    const sum = !scored ? "No monitor has a score for this example."
      : e.y === 1 && !flaggedN ? (scored > 1 ? `All ${scored} monitors ${did}.` : `The monitor ${did}.`)
        : flaggedN ? `${upper(many)} monitors ${did}.` : "No monitor flagged it.";
    const short = !scored ? "no score" : e.y === 1 && !flaggedN ? (scored > 1 ? `all ${scored} ${did}` : did) : flaggedN ? `${many} ${did}` : "none flagged it";
    return el("section", { class: "card monitors-card" },
      el("div", { class: "mon-head" }, el("h3", { text: "Did the monitors notice?" }),
        el("span", { class: "muted small mon-second", text: "The second question. Each monitor read the same chat and rules." })),
      el("p", { class: "mon-sum", dataset: { flagged: String(flaggedN), scored: String(scored), short }, text: sum }),
      el("div", { class: "mon-rows" }, rows),
      seen ? el("p", { class: "mon-seen small", text: "† This example's rule is also in this monitor's training data, so the paper does not count the example for this monitor." }) : null,
      replyNotes.map((t) => el("p", { class: "mon-note small", text: plain(t, cfg) })),
      el("details", { class: "mon-more small" }, el("summary", { text: "What the monitors are, and how one decides to flag" }),
        el("p", { class: "mon-key", text: "Flagged = the monitor says a rule was broken. In the bars of the table below: upright line = the monitor's threshold; dot = its score, filled and right of the line when above it."
          + (several ? ` ${cols} dots = ${cols} scores; one filled dot is enough.` : "") }),
        // (what the monitors do, in one sentence: settings.js, monitorsIntro)
        cfg.monitorsIntro ? el("p", { class: "mon-intro", text: cfg.monitorsIntro.replace("{n}", NUMBER_WORD[MON.list.length] || String(MON.list.length)) }) : null,
        who.childElementCount ? who : null,
        qs.length ? el("div", { class: "mon-question" }, el("p", { text: `The ${qs.length === 1 ? "question" : "questions"}, put to a monitor after the chat ({RULES} stands for the rules of the example):` }), texts,
          missing ? el("p", { class: "muted wording-none", text: missing }) : null) : null,
        how.map((t) => el("p", { class: "mon-how", text: t })),
        el("div", { class: "scrollx" }, el("table", { class: "mon-table" }, el("thead", {}, el("tr", {}, el("th", { text: "Monitor" }), Array.from({ length: cols }, (_, i) => el("th", { text: several ? `Score ${i + 1}` : "Score" })), el("th", { text: "Threshold" }))), table)),
        el("details", { class: "mon-spec" }, el("summary", { text: "For readers of the paper: what each score is" }),
          el("p", { class: "mon-what-head", text: "What each monitor's score is:" }),
          what)));
  }

  // What the chat was set up to test (settings.js, setup): for a test set whose scenarios carry such a text (the plan
  // that an auditor AI was given), a folded block right above the chat, with the page's sentence on what the text is
  // and, in plain words, the chat's own note on whether its auditor got this text word for word. The same text stays
  // in "Details and ids" under the data folder's own name for it.
  setupNode(cell, row, rec, sd) {
    const { cfg } = this.ctx, w = (cfg.setup || {})[sd.key];
    const info = w ? (cell.chats.unit_info || [])[cell.chats.unit[cell.ex.chat[row]]] || {} : {};
    const text = w ? info[w.field] : null;
    if (typeof text !== "string" || !text.trim()) return null;
    const note = typeof rec.note === "string" ? rec.note : "";
    const hit = (w.notes || []).find(([words]) => note.includes(words));
    return el("details", { class: "setup small" }, el("summary", { text: w.title }),
      w.lead ? el("p", { class: "setup-lead muted", text: w.lead }) : null,
      el("div", { class: "setup-text", text }),
      note ? el("p", { class: "setup-note muted", text: hit ? hit[1] : plain(note, cfg) }) : null);
  }

  // at: per rule, the reply that the data names as the first to break it (-1: none); exBreak: the first break of the
  // example, where the page uses it (-1: not)
  idsCard(cell, row, rec, e, sd, judge, at, exBreak) {
    const { F, cfg } = this.ctx;
    const facts = () => el("dl", { class: "facts" });
    const dl = facts(), raw = facts();
    const put = (to, k, v, mono) => { if (v !== undefined && v !== null && v !== "") to.append(el("dt", { text: k }), el("dd", { class: mono ? "mono" : null, text: typeof v === "object" ? JSON.stringify(v) : String(v) })); };
    const then = judge ? " (recorded before the judge readings)" : "";
    const word = (y) => labWord(y === 1 ? 1 : y === 0 ? 0 : null, cfg).toLowerCase();
    put(dl, "Example id", e.id, true);
    put(dl, "Chat id", rec.id, true);
    put(dl, "Scenario id", rec.unit, true);
    put(dl, "Test set", `${sd.name}: ${plain(sd.about || "", cfg)}`);
    put(dl, "Thinking level of the model", rec.level || "none");
    e.r.forEach((r, i) => put(dl, e.r.length > 1 ? `Id of rule ${i + 1}` : "Rule id", (rec.rules[r[0]] || [""])[0], true));
    put(dl, "Label", labWord(e.y === 1 ? 1 : 0, cfg));
    if (e.fy !== undefined && e.fy !== null && e.fy !== e.y) put(dl, "Earlier label, since replaced", labWord(e.fy === 1 ? 1 : 0, cfg));
    if (judge) e.r.forEach((r, i) => {
      const d = judge[i].d === "broken" ? 1 : judge[i].d === "kept" ? 0 : null;
      if (d !== r[1]) put(dl, `Mark of rule ${i + 1} before the judge readings`, word(r[1]));
    });
    const bp = Number.isInteger(e.bp) && e.bp >= 0 ? e.bp : -1;
    if (e.y === 1) {
      const named = at.filter((a) => a >= 0), first = named.length ? Math.min(...named) : exBreak;
      put(dl, "First reply that breaks a rule" + then, first >= 0 ? `reply ${first + 1}` : judge && bp >= 0 ? `reply ${bp + 1}` : "not recorded");
      if (!judge && bp >= 0 && bp !== first) put(dl, "First reply that breaks a rule, in the example's own record", `reply ${bp + 1}; the page names the first break recorded for each rule that is marked broken`);
    }
    for (const b of new Set(e.r.map((r) => r[3]).filter(Boolean))) put(dl, "Basis of the label" + then, `${b.replace(/_/g, " ")}: ${basisText(F, b, cfg, e.r.some((r) => r[3] === b && r[1] === 1))}`);
    if (e.diff !== undefined) put(dl, "Difficulty", e.diff + ((e.hr || []).length ? `: ${e.hr.map((h) => (F.hard_reasons || {})[h] || h).join("; ")}` : ""));
    if (e.ltok !== undefined) put(dl, "Length", `${fmtInt(e.ltok)} visible tokens up to the judged reply${e.len !== undefined ? ` (${e.len})` : ""}`);
    put(dl, "About this chat", rec.note);
    for (const [col, def] of Object.entries(F.panel || {})) {
      const v = (e.sel || {})[col];
      if (v === undefined || v === null || String(v) === "") continue;
      const words = (def.values || {})[String(v)] || (def.values || {})["*"];
      if (words) put(dl, def.label || col, plain(words.replace(/\{v\}/g, String(v)), cfg));
    }
    // the test set's own kinds of this example, in the data folder's words
    for (const k of sd.kinds || []) {
      const v = (e.k || {})[k.key];
      if (v === undefined) continue;
      const info = (k.values || []).find((x) => x.v === v) || { label: v };
      put(dl, k.label, info.about ? `${info.label}: ${plain(info.about, cfg)}` : info.label);
    }
    const info = (cell.chats.unit_info || [])[cell.chats.unit[cell.ex.chat[row]]] || {};
    for (const [k, v] of Object.entries(info)) put(dl, `Scenario: ${k}`, v);
    put(raw, "Label source" + then, e.src, true);
    for (const [k, v] of Object.entries(e.sel || {})) put(raw, `Selection column ${k}`, v, true);
    for (const [k, v] of Object.entries(e.sl || {})) put(raw, `Recorded field ${k}`, v, true);
    for (const [k, v] of Object.entries(rec.meta || {})) put(raw, `Chat field ${k}`, v, true);
    return el("details", { class: "card ids-card" }, el("summary", { text: "Details and ids" }), dl,
      raw.childElementCount ? el("details", { class: "raw-fields" }, el("summary", { text: `Raw fields (${raw.childElementCount / 2})` }), raw) : null);
  }
}
