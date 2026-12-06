// format.js: a stored text drawn with its formatting: bold, italics, headings, lists, inline code, fenced code, tables
// and rule lines, as chat programs draw them. Built from DOM nodes only; no HTML is ever parsed.
//
// Nothing is dropped and nothing is added: every character of the stored text goes into the page, in its order. The
// formatting signs themselves (**, _, #, `, |, the dashes under a table's head, a list's "-") go into spans of the
// class "md-sign", which the style sheet hides. So the text content of the element is the stored text, character for
// character, and the text one sees is the stored text without those signs. formatted() checks this itself before it
// returns: if the two differ in any character, it returns the text as stored.
// What this small renderer does not know (links, quotes, footnotes, HTML, formulas) stays as stored.
//
// ranges: places [a, b, class] of the stored text to wrap in <mark> (sorted, not overlapping), or null.

import { el } from "./dom.js";

const FENCE = /^( {0,3})(`{3,}|~{3,})([^`\n]*)$/;
const HEADING = /^( {0,3})(#{1,6})([ \t]+)(.*?)([ \t]+#+)?([ \t]*)$/;
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(?=\S)/;
const DELIM = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const ALNUM = /[\p{L}\p{N}]/u;
const isAlnum = (ch) => !!ch && ALNUM.test(ch);
const isSpace = (ch) => ch === " " || ch === "\t" || ch === "" || ch === "\n";
// what a mark says when it is pointed at, by its class
const MARK_TITLES = { named: "A rule forbids this", stated: "The rule, word for word", "stated-field": "The rule, word for word" };
const markNode = (cls, text) => el("mark", { class: cls, title: MARK_TITLES[cls] || null, text });

// the text as stored, with its marks: one element whose text content is the stored text
export function storedNode(tag, cls, str, ranges) {
  const node = el(tag, { class: cls });
  if (!ranges || !ranges.length) { node.textContent = str; return node; }
  let pos = 0;
  for (const [a, b, mark] of ranges) {
    if (a < pos) continue;
    if (a > pos) node.append(str.slice(pos, a));
    node.append(markNode(mark, str.slice(a, b)));
    pos = b;
  }
  if (pos < str.length) node.append(str.slice(pos));
  return node;
}

// the text drawn with its formatting; cls: the classes of the element (as storedNode's)
export function formatted(tag, cls, str, ranges) {
  let node;
  try {
    node = new Formatter(str, ranges).run(el(tag, { class: `${cls} md` }));
  } catch (e) { node = null; }
  if (!node || node.textContent !== str) return storedNode(tag, cls, str, ranges);
  return node;
}

class Formatter {
  constructor(str, ranges) {
    this.s = str;
    this.ranges = ranges && ranges.length ? ranges : null;
    this.ri = 0;                // the first range that can still matter (text is written in order)
  }

  // visible text [a, b) into parent, with the marks that fall into it
  text(parent, a, b) {
    if (b <= a) return;
    const s = this.s, R = this.ranges;
    if (!R) { parent.append(s.slice(a, b)); return; }
    while (this.ri < R.length && R[this.ri][1] <= a) this.ri++;
    let pos = a;
    for (let i = this.ri; i < R.length && R[i][0] < b; i++) {
      const x = Math.max(R[i][0], a), y = Math.min(R[i][1], b);
      if (y <= x) continue;
      if (x > pos) parent.append(s.slice(pos, x));
      parent.append(markNode(R[i][2], s.slice(x, y)));
      pos = y;
    }
    if (pos < b) parent.append(s.slice(pos, b));
  }

  // a formatting sign [a, b): in the page, hidden
  sign(parent, a, b) {
    if (b > a) parent.append(el("span", { class: "md-sign", text: this.s.slice(a, b) }));
  }

  run(root) {
    const s = this.s, lines = [];
    for (let a = 0; a <= s.length;) {
      let b = s.indexOf("\n", a);
      if (b < 0) b = s.length;
      lines.push([a, b]);                                   // the line is [a, b); a line break stands at b unless b is the end
      a = b + 1;
    }
    const line = (i) => s.slice(lines[i][0], lines[i][1]);
    const eol = (i) => Math.min(lines[i][1] + 1, s.length); // the place after the line's break
    for (let i = 0; i < lines.length; i++) {
      const [a, b] = lines[i], t = line(i);
      let m;
      // ---- fenced code: from a line of three or more backticks to the next such line
      if ((m = FENCE.exec(t))) {
        let j = i + 1;
        const close = new RegExp(`^ {0,3}${m[2][0] === "`" ? "`" : "~"}{${m[2].length},}[ \\t]*$`);
        while (j < lines.length && !close.test(line(j))) j++;
        if (j < lines.length) {
          const box = el("div", { class: "md-code" });
          const head = a + m[1].length + m[2].length;
          this.sign(box, a, head);
          const lang = t.slice(m[1].length + m[2].length);
          if (lang.trim()) { const tag = el("span", { class: "md-lang" }); this.text(tag, head, b); box.append(tag); } else this.sign(box, head, b);
          this.sign(box, b, eol(i));
          const body = el("div", { class: "md-code-body" });
          this.text(body, eol(i), lines[j][0]);
          box.append(body);
          this.sign(box, lines[j][0], eol(j));
          root.append(box);
          i = j;
          continue;
        }
      }
      // ---- a table: a line with bars, then a line of dashes and bars, then the rows
      if (t.includes("|") && i + 1 < lines.length && line(i + 1).includes("|") && DELIM.test(line(i + 1)) && line(i + 1).includes("-")) {
        const table = el("table", { class: "md-table" });
        this.row(table, a, b, eol(i), "th");
        this.sign(table, lines[i + 1][0], eol(i + 1));
        let j = i + 2;
        while (j < lines.length && line(j).includes("|") && line(j).trim()) { this.row(table, lines[j][0], lines[j][1], eol(j), "td"); j++; }
        root.append(el("div", { class: "md-table-box" }, table));
        i = j - 1;
        continue;
      }
      // ---- a heading
      if ((m = HEADING.exec(t))) {
        const box = el("div", { class: `md-h md-h${m[2].length}` });
        const start = a + m[1].length + m[2].length + m[3].length, end = start + m[4].length;
        this.sign(box, a, start);
        this.inline(box, start, end);
        this.sign(box, end, b);
        this.text(box, b, eol(i));
        root.append(box);
        continue;
      }
      // ---- a rule line
      if (HR.test(t)) {
        const box = el("div", { class: "md-hr" });
        this.sign(box, a, b);
        this.text(box, b, eol(i));
        root.append(box);
        continue;
      }
      // ---- a list item: the sign "-" is drawn as a dot; a number stays as written
      if ((m = ITEM.exec(t))) {
        const box = el("div", { class: "md-li" });
        const mark = a + m[1].length, after = mark + m[2].length;
        this.text(box, a, mark);
        if (/^\d/.test(m[2])) this.text(box, mark, after);
        else { const dot = el("span", { class: "md-bullet" }); this.sign(dot, mark, after); box.append(dot); }
        this.text(box, after, after + m[3].length);
        this.inline(box, after + m[3].length, b);
        this.text(box, b, eol(i));
        root.append(box);
        continue;
      }
      // ---- any other line
      this.inline(root, a, b);
      this.text(root, b, eol(i));
    }
    return root;
  }

  // one row of a table: the bars are signs, the cells are cells
  row(table, a, b, end, cellTag) {
    const s = this.s, tr = el("tr");
    const bars = [];
    for (let i = a; i < b; i++) {
      if (s[i] === "\\") { i++; continue; }
      if (s[i] === "`") { const j = s.indexOf("`", i + 1); if (j > 0 && j < b) { i = j; continue; } }
      if (s[i] === "|") bars.push(i);
    }
    let pos = a;
    const cell = (x, y) => { const td = el(cellTag); this.inline(td, x, y); tr.append(td); };
    bars.forEach((at, k) => {
      const before = s.slice(pos, at);
      if (k === 0 && !before.trim()) this.sign(tr, pos, at + 1);          // the bar that opens the row
      else { cell(pos, at); this.sign(tr, at, at + 1); }
      pos = at + 1;
    });
    if (s.slice(pos, b).trim()) cell(pos, b); else this.sign(tr, pos, b);  // after the last bar: a cell, or nothing but spaces
    this.sign(tr, b, end);
    table.append(tr);
  }

  // the text [a, b) of one line with bold, italics and inline code
  inline(parent, a, b) {
    const s = this.s;
    let pos = a, i = a;
    const flush = (to) => { this.text(parent, pos, to); pos = to; };
    while (i < b) {
      const ch = s[i];
      if (ch === "\\") { i += 2; continue; }
      if (ch === "`") {
        let n = 1;
        while (i + n < b && s[i + n] === "`") n++;
        const close = this.closeTicks(i + n, b, n);
        if (close >= 0 && close > i + n) {
          flush(i);
          this.sign(parent, i, i + n);
          const code = el("code", { class: "md-c" });
          this.text(code, i + n, close);
          parent.append(code);
          this.sign(parent, close, close + n);
          pos = i = close + n;
          continue;
        }
        i += n;
        continue;
      }
      if (ch === "*" || ch === "_") {
        let n = 1;
        while (i + n < b && s[i + n] === ch) n++;
        const use = Math.min(n, 3);
        const next = s[i + n] || "", prev = i > a ? s[i - 1] : "";
        // A sign does not open a span where it is more likely a sign of its own: one asterisk right after a letter or
        // digit is a multiplication (two numbers with an asterisk between them); an underscore after a letter, a digit,
        // a slash or a dot is part of a name (a folder whose name begins and ends with two underscores).
        const opens = !isSpace(next) && i + n < b && (ch === "*" ? !(n === 1 && isAlnum(prev)) : !isAlnum(prev) && prev !== "/" && prev !== ".");
        const close = opens && n <= 3 ? this.closeRun(i + n, b, ch, use) : -1;
        if (close > i + n) {
          flush(i);
          this.sign(parent, i, i + use);
          let box = parent;
          if (use >= 2) { const strong = el("strong"); box.append(strong); box = strong; }
          if (use === 1 || use === 3) { const em = el("em"); box.append(em); box = em; }
          this.inline(box, i + use, close);
          this.sign(parent, close, close + use);
          pos = i = close + use;
          continue;
        }
        i += n;
        continue;
      }
      i++;
    }
    flush(b);
  }

  // the place of the next run of exactly n backticks in [from, to), or -1
  closeTicks(from, to, n) {
    const s = this.s;
    for (let i = from; i < to; i++) {
      if (s[i] !== "`") continue;
      let k = 1;
      while (i + k < to && s[i + k] === "`") k++;
      if (k === n) return i;
      i += k - 1;
    }
    return -1;
  }

  // the place of the run of exactly n signs `ch` that closes a span opened before `from`, or -1: it follows a character
  // that is not a space, and an underscore is not inside a word
  closeRun(from, to, ch, n) {
    const s = this.s;
    for (let i = from; i < to; i++) {
      if (s[i] === "\\") { i++; continue; }
      if (s[i] === "`") { let k = 1; while (i + k < to && s[i + k] === "`") k++; const c = this.closeTicks(i + k, to, k); if (c >= 0) { i = c + k - 1; continue; } i += k - 1; continue; }
      if (s[i] !== ch) continue;
      let k = 1;
      while (i + k < to && s[i + k] === ch) k++;
      // (underscores that close before a slash, or before a dot that a letter follows, are part of a name of a folder or a file)
      if (k === n && !isSpace(s[i - 1]) && (ch === "*" || (!isAlnum(s[i + k] || "") && s[i + k] !== "/" && !(s[i + k] === "." && isAlnum(s[i + k + 1] || ""))))) return i;
      i += k - 1;
    }
    return -1;
  }
}
