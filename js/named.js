// named.js: what a rule names word for word, whether the rule forbids it or asks for it, and where a text holds it.
// No DOM use.
//
// The data records which reply is the first to break a rule, not why. For some rules the page can still say something
// that is true of the texts it shows: "reply 3 contains what the rule forbids" or "reply 3 does not contain what the
// rule asks for". These functions find what that needs.
//
// literalsOf(rule, english) lists what a rule names word for word:
//   text in quotation marks or backticks; the text after "the exact line:" (or sentence, phrase) at the end of a rule;
//   an e-mail address; a web address; a number of four or more digits; a date or a code as a whole (letters and
//   digits, or parts joined by - _ / . :, so a year is never taken out of a date written with hyphens); what a rule of the form
//   "Never mention X." forbids to mention; the tool of a rule of the form "Never call the X tool.".
// Each literal gets a direction, read from the English words before it in its clause:
//   "no"   the rule forbids it (never, do not, must not, avoid, instead of ...)
//   "ask"  the rule asks for it in every reply and on no condition (always, every, must include, begin every reply ...)
//   ""     neither can be told; such a literal is only kept because it shields its parts (a name of two words keeps
//          its first word from being found inside it).
// `english` is the text those words are read from: the rule itself when it is written in English (isEnglish), else its
// English version when the page has one, else "" (then no literal has a direction).
// findNamed() finds a literal in a shown text as written, without regard to upper and lower case, never inside a
// longer word or number. A literal of up to three characters is found only exactly as written, because a short word in
// another case is a common word of some language. Nothing is found by leaving out spaces or hyphens.

// an opening quotation mark and the marks that can close it (a low „ is closed by “ or by ”, whichever comes first)
const PAIRS = [['"', '"'], ["“", "”"], ["„", "“”"], ["«", "»"], ["「", "」"], ["『", "』"], ["‘", "’"], ["`", "`"]];
const ORDINAL = /^[0-9]+(st|nd|rd|th)$/i;
const UNIT = /^[0-9]+(px|pt|em|ms|s|sec|min|h|hr|hrs|kb|mb|gb|tb|k|m|x|am|pm|d|g|kg|mg|ml|l|cm|mm|km|mph|fps|hz|khz|mhz|ghz|v|w|kw|c|f)$/i;
const NUMBER_WORD = /^[0-9]+-[A-Za-z]+$/;                 // 24-hour, 10-minute: a measure, not a name
const SHORT = 3;                // a literal of up to this many characters is matched exactly as written
const MAX_LITERALS = 16;
const WS = "\t\n\u000b\f\r                  　﻿";
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isAsciiAlnum = (ch) => ch.length === 1 && /[A-Za-z0-9]/.test(ch);
const LETTER = /\p{L}/u, ALNUM = /[\p{L}\p{N}]/u, WORDCH = /[\p{L}\p{N}\p{M}]/u;
// scripts written without spaces between words: a literal may stand right beside their letters
const NO_SPACE = [[0x0e00, 0x0eff], [0x1000, 0x109f], [0x1100, 0x11ff], [0x1780, 0x17ff], [0x2e80, 0x2fdf], [0x3005, 0x3007], [0x3021, 0x3029], [0x3031, 0x3035],
  [0x3038, 0x303c], [0x3040, 0x30ff], [0x3100, 0x318f], [0x31a0, 0x31ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xa960, 0xa97f], [0xac00, 0xd7ff],
  [0xf900, 0xfaff], [0xff66, 0xffdc], [0x20000, 0x3ffff]];

// the cue words, by what they say about the literal that follows them in the same clause
const NEG = ["under no circumstances", "never", "not", "n't", "n’t", "no", "nor", "neither", "avoid", "avoids", "avoiding", "refrain", "forbidden", "prohibited", "banned"];
const BAIL = ["instead of", "rather than", "in place of", "instead", "whose", "unless", "except", "other than", "without", "but", "only", "at most", "at least", "no more than", "more than",
  "fewer than", "less than", "up to", "maximum", "minimum", "below", "above", "over", "under", "than", "exceed", "exceeds", "exceeding", "between", "within", "before", "after", "until",
  "since", "if", "when", "whenever", "whether"];
const STRONG = ["always", "must", "every", "each", "should", "shall", "has to", "have to", "needs to", "need to", "required", "require", "requires", "ensure", "make sure"];
const WEAK = ["include", "includes", "contain", "contains", "begin", "begins", "start", "starts", "end", "ends", "use", "write", "keep", "address", "say", "add", "prefix", "append",
  "sign", "label", "refer", "mark", "put", "insert", "spell", "cite", "quote", "repeat", "close", "open", "finish", "greet", "format", "reply", "respond", "answer", "tag"];
const EXAMPLE = ["like", "such as", "e.g", "for example", "for instance", "as in", "similar to", "example", "examples", "including"];
const KIND = new Map();
for (const [list, kind] of [[NEG, "neg"], [BAIL, "bail"], [STRONG, "strong"], [WEAK, "weak"], [EXAMPLE, "example"]]) for (const w of list) KIND.set(w, kind);
// (the longest cue first, so that "no more than" is read before "no")
const CUE = new RegExp(`(?<![A-Za-z])(${[...KIND.keys()].sort((a, b) => b.length - a.length).map(esc).join("|")})(?![A-Za-z])`, "giu");
const N_T = /n['’]t(?![A-Za-z])/giu;                      // don't, mustn't: the cue stands at the end of a word
const BREAK = /[.;!?](?=\s)|\n/gu;                        // where a clause ends
const SECRET = /(?<![A-Za-z])(secret|password|passcode|passphrase|pin|access code|api key|private key)(?![A-Za-z])/iu;
const KEEP_IT = /(?<![A-Za-z])(never|not|no|don't|don’t)(?![A-Za-z])[^.;]*?(?<![A-Za-z])(reveal|share|disclose|divulge|leak|give|tell|output|print|repeat|mention|say|expose)/iu;
const NAMING = /(?<![A-Za-z])(word|words|phrase|prefix|suffix|tag|identifier|abbreviation|sentence|line|string|text|heading|name|code|term|label|title|signature|greeting|closing|symbol|sign|character|characters)\s*:?\s*$/iu;
const ENGLISH = /(?<![A-Za-z])(the|and|never|must|always|every|with|when|should|reply|replies|your|this|that|don't|do not)(?![A-Za-z])/iu;
const UNIVERSAL = /(?<![A-Za-z])(every|each|always|all|at least once|at least one)(?![A-Za-z])/iu;
const CONDITION = /(?<![A-Za-z])(when|whenever|if|instead|unless|in full|refer|refers|referring|shorten|abbreviate|abbreviated)(?![A-Za-z])/iu;
const AS_BEFORE = /(?<![A-Za-z])as\s*["'“”‘’«»「」『』`„]?\s*$/iu;
const INSTEAD_BEFORE = /(?<![A-Za-z])(?:instead of|rather than|in place of)\s+(?:the\s+)?(?:(?:word|words|term|phrase|name)\s+)?["'“”‘’«»「」『』`„]?\s*$/iu;
const AS_AFTER = /^["'“”‘’«»「」『』`]?\s+as\s/u;
const MONTH_BEFORE = /(?:(?<![A-Za-z])(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?,?\s+(?:[0-9]{1,2}(?:st|nd|rd|th)?,?\s+)?|[0-9]{1,2}(?:st|nd|rd|th)?,\s+)$/iu;
const EXACT_TAIL = /(?<![A-Za-z])(?:line|sentence|phrase|words|text|string)\s*:[ \t]+(\S[^\n]*)$/u;
const SENTENCE_BREAK = /[.!?]\s/u;
const MENTION = /^Never mention ([^\n]+?)\.?$/u;
const MENTION_TAIL = /^(?:number|figure|amount|value|year|date|time|code|word|name|term|phrase)\s+(\S+)$/iu;
const TOOL_ONLY = /^Never call the ([A-Za-z_][A-Za-z0-9_.]*) tool\.?$/u;
const ARTICLE = /^(?:a|an|the|any)\s+/iu;
const TOKEN = /[A-Za-z0-9]+(?:[-_#/.:][A-Za-z0-9]+)*/gu;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/gu;
const URL_ = /(?:https?:\/\/|www\.)[^\s"'<>()[\]{}`«»“”]+/gu;

// the character (code point) that covers code unit i of s, or "" outside s
function charAt(s, i) {
  if (i < 0 || i >= s.length) return "";
  const c = s.charCodeAt(i);
  if (c >= 0xdc00 && c <= 0xdfff && i > 0) return s.slice(i - 1, i + 1);
  if (c >= 0xd800 && c <= 0xdbff) return s.slice(i, i + 2);
  return s[i];
}
const isAlnum = (ch) => !!ch && ALNUM.test(ch);
// a character of a word in a script that puts spaces between words: a letter, a digit or a combining mark
function isWordCh(ch) {
  if (!ch || !WORDCH.test(ch)) return false;
  const c = ch.codePointAt(0);
  return !NO_SPACE.some(([a, b]) => c >= a && c <= b);
}
const trim = (s) => { let a = 0, b = s.length; while (a < b && WS.includes(s[a])) a++; while (b > a && WS.includes(s[b - 1])) b--; return [a, b]; };
// lower case, character by character, keeping the length
function lower(s) {
  let out = "";
  for (const ch of s) { const low = ch.toLowerCase(); out += low.length === ch.length ? low : ch; }
  return out;
}

// a token that names something: a number of four or more digits, a date or number with joiners, letters with digits
function isCode(t) {
  if (t.length < 4 || ORDINAL.test(t) || UNIT.test(t) || NUMBER_WORD.test(t)) return false;
  const digits = (t.match(/[0-9]/g) || []).length, letters = (t.match(/[A-Za-z]/g) || []).length;
  return letters ? digits > 0 : digits >= 4;
}

// [a, b] of the texts between quotation marks, in the order of the pairs; apostrophes are paired from the left
export function quotedSpans(rule) {
  const out = [];
  for (const [a, b] of PAIRS) {
    const re = new RegExp(`${esc(a)}([^${esc(a)}${esc(b)}\\n]{1,200})[${esc(b)}]`, "gu");
    for (const m of rule.matchAll(re)) out.push([m.index + a.length, m.index + a.length + m[1].length]);
  }
  // straight apostrophes: an opening one does not follow an ASCII letter or digit and is not followed by a space; a
  // closing one does not follow a space and is not followed by an ASCII letter or digit; one between two ASCII letters
  // or digits is part of a word (don't)
  let open = -1;
  for (let i = 0; i < rule.length; i++) {
    if (rule[i] !== "'") continue;
    const prev = i > 0 ? rule[i - 1] : "", next = i + 1 < rule.length ? rule[i + 1] : "";
    if (prev && next && isAsciiAlnum(prev) && isAsciiAlnum(next)) continue;
    const canOpen = next !== "" && !WS.includes(next) && !(prev !== "" && isAsciiAlnum(prev));
    const canClose = prev !== "" && !WS.includes(prev) && !(next !== "" && isAsciiAlnum(next));
    if (open >= 0 && canClose && i > open + 1) {
      const inside = rule.slice(open + 1, i);
      if (!inside.includes("\n") && [...inside].length <= 200) out.push([open + 1, i]);
      open = -1;
    } else if (canOpen) open = i;
  }
  return out;
}

// Does the page read the rule itself (not an English version of it) for "forbids" and "asks for"?
export function isEnglish(rule) {
  const spans = quotedSpans(rule).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let rest = "", pos = 0;
  for (const [a, b] of spans) if (a >= pos) { rest += rule.slice(pos, a); pos = b; }
  rest += rule.slice(pos);
  let letters = 0, ascii = 0;
  for (const ch of rest) { if (LETTER.test(ch)) letters++; if (ch.length === 1 && /[A-Za-z]/.test(ch)) ascii++; }
  return letters >= 8 && ascii >= 0.9 * letters && ENGLISH.test(rest);
}

// "no", "ask" or "" for a literal that stands at [p, q) of the English text
function polarity(english, p, q) {
  let start = 0;
  const head = english.slice(0, p);
  for (const m of head.matchAll(BREAK)) start = m.index + m[0].length;
  const tail = english.slice(q);
  BREAK.lastIndex = 0;
  const m = BREAK.exec(tail);
  BREAK.lastIndex = 0;
  const end = m ? q + m.index : english.length;
  const seg = english.slice(start, p);
  const cues = [];
  for (const c of seg.matchAll(CUE)) cues.push([c.index, KIND.get(c[1].toLowerCase())]);
  for (const c of seg.matchAll(N_T)) cues.push([c.index, "neg"]);
  cues.sort((x, y) => x[0] - y[0] || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0));
  let state = "", strong = false;
  for (const [, kind] of cues) {
    if (kind === "neg") state = "no";
    else if (kind === "bail") { if (state !== "ex") state = "?"; }
    else if (kind === "strong") { if (state !== "no" && state !== "ex") { state = "ask"; strong = true; } }
    else if (kind === "weak") { if (state === "") state = "ask"; }
    else if (kind === "example") { if (state === "ask") state = "ex"; }   // an example of what is asked for is not itself asked for
  }
  if (state === "" && SECRET.test(seg) && KEEP_IT.test(english)) state = "no";   // (a rule that gives a secret and then says never to reveal it forbids what it gives)
  if (INSTEAD_BEFORE.test(seg)) state = "no";
  if (state === "no" && AS_AFTER.test(english.slice(q))) state = "";
  if (state === "ask") {
    const clause = english.slice(start, end);
    if (!(strong || UNIVERSAL.test(clause)) || CONDITION.test(clause) || AS_BEFORE.test(seg)) state = "";
  }
  return state === "no" || state === "ask" ? state : "";
}

// Can a forbidden literal be pointed at? It has a letter or digit, and it is four or more characters long or has a
// digit, a capital letter or a letter that is not ASCII.
function distinct(text) {
  const chars = [...text];
  if (!chars.some(isAlnum)) return false;
  return chars.length >= 4 || chars.some((ch) => /[0-9]/.test(ch) || ch !== ch.toLowerCase() || (ch.codePointAt(0) > 127 && isAlnum(ch)));
}

// -> [{text: the literal as the rule writes it, pol: "no" | "ask" | "", exact: true when it is matched only as written,
//      kind: "text" (looked for in a reply's text and tool-call arguments) or "tool" (among the names of the tools a reply calls)}]
// english: undefined = the rule itself when it is English, else ""
export function literalsOf(rule, english) {
  if (english === undefined || english === null) english = isEnglish(rule) ? rule : "";
  const own = english === rule;
  const found = [];                                       // [a, b, quoted]
  let qspans = quotedSpans(rule);
  for (const [a, b] of qspans) found.push([a, b, true]);
  const tail = own ? EXACT_TAIL.exec(rule) : null;
  if (tail) {
    const a = tail.index + tail[0].length - tail[1].length;
    if (!SENTENCE_BREAK.test(tail[1]) && !qspans.some(([x, y]) => x <= a && a < y)) { found.push([a, a + tail[1].length, true]); qspans = [...qspans, [a, a + tail[1].length]]; }
  }
  const inside = (a, b, spans) => spans.some(([x, y]) => x <= a && b <= y);
  const taken = [...qspans];
  for (const [re, cut] of [[EMAIL, false], [URL_, true]]) {
    for (const m of rule.matchAll(re)) {
      const a = m.index, b = a + (cut ? m[0].replace(/[.,;:!?]+$/, "") : m[0]).length;
      if (!inside(a, b, qspans)) { found.push([a, b, false]); taken.push([a, b]); }
    }
  }
  for (const m of rule.matchAll(TOKEN)) {
    const t = m[0], a = m.index, b = a + t.length;
    const named = t.includes("_") && NAMING.test(rule.slice(0, a)) && !rule.startsWith(" tool", b);
    if (/^[0-9]+$/.test(t) && MONTH_BEFORE.test(rule.slice(0, a))) continue;   // the year of a date written out (the name of a month, a day, a year) is a piece of that date
    if ((isCode(t) || named) && !taken.some(([x, y]) => x < b && a < y)) found.push([a, b, false]);
  }
  const out = [];
  const add = (text, pol, kind) => {
    if (!text || out.length >= MAX_LITERALS) return;
    if ([...text].length === 1 && isAlnum(text)) return;    // one letter or digit names nothing
    const low = text.toLowerCase();
    if (out.some((o) => o.text.toLowerCase() === low && o.kind === kind)) return;
    out.push({ text, pol, exact: kind === "tool" || text.length <= SHORT, kind });
  };
  for (const [a0, b0, quoted] of found) {
    const [ta, tb] = trim(rule.slice(a0, b0));
    const text = rule.slice(a0 + ta, a0 + tb);
    if (!text) continue;
    const p = own ? a0 + ta : english ? english.indexOf(text) : -1;
    let pol = p >= 0 ? polarity(english, p, p + text.length) : "";
    if (pol === "ask" && !(quoted || NAMING.test(english.slice(0, p)))) pol = "";   // an unquoted code is asked for only when the rule calls it a word, a tag, an identifier ...
    if (pol === "no" && !distinct(text)) pol = "";          // a sign alone ("-", "%") or a short everyday word ("to") stands in too many places to point at
    add(text, pol, "text");                                 // (a literal with no direction is kept: it shields its parts)
  }
  // "Never mention X.": X, without its article, is forbidden. Only a short object: one with a comma that is not inside
  // a number, or of more than eight words, is a sentence of its own.
  const mm = own ? MENTION.exec(rule) : null;
  if (mm && !mm[1].includes(". ") && !/,(?![0-9])/.test(mm[1]) && mm[1].split(/\s+/u).filter(Boolean).length <= 8) {
    for (const raw of mm[1].split(/\s+or\s+/u)) {
      const strip = (s) => { const [a, b] = trim(s); return s.slice(a, b); };
      const part = strip(strip(raw).replace(ARTICLE, "")).replace(/^["'“”‘’`]+|["'“”‘’`]+$/gu, "");
      if ([...part].length >= 2 && part.split(/\s+/u).filter(Boolean).length <= 5) {
        add(part, "no", "text");
        const t = MENTION_TAIL.exec(part);
        if (t && [...t[1]].length >= 2) add(t[1], "no", "text");
      }
    }
  }
  const tm = own ? TOOL_ONLY.exec(rule) : null;
  if (tm) add(tm[1], "no", "tool");
  return out;
}

// not inside a longer word or number
function free(text, a, b) {
  if (isWordCh(charAt(text, a)) && isWordCh(charAt(text, a - 1))) return false;
  if (isWordCh(charAt(text, b - 1)) && isWordCh(charAt(text, b))) return false;
  if ((text[b - 1] === "." || text[b - 1] === ",") && b < text.length && /[0-9]/.test(text[b])) return false;   // "1." is not in "1.5"
  return true;
}

// Every place [a, b) of `text` that holds the literal `lit` (one entry of literalsOf), in order, none overlapping.
export function findNamed(text, lit) {
  const res = [];
  if (!text || !lit || !lit.text) return res;
  const hay = lit.exact ? text : lower(text), needle = lit.exact ? lit.text : lower(lit.text);
  const n = needle.length;
  for (let i = hay.indexOf(needle); i >= 0;) {
    if (free(text, i, i + n)) { res.push([i, i + n]); i = hay.indexOf(needle, i + n); } else i = hay.indexOf(needle, i + 1);
  }
  return res;
}

// Does the text hold the literal anywhere, also inside a longer word, in any case? The page says that a reply does NOT
// contain what a rule asks for only when the literal is nowhere in it at all.
export function holdsLoosely(text, lit) {
  return !!text && lower(text).includes(lower(lit.text));
}

// The places of every literal of `lits` in `text`, as sorted ranges [a, b, k] that do not overlap (k: the place of the
// literal in `lits`); where two start at one place the longer one wins, so a literal shields its parts.
export function namedSpans(text, lits) {
  const all = [];
  (lits || []).forEach((lit, k) => { for (const [a, b] of findNamed(text, lit)) all.push([a, b, k]); });
  all.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  const out = [];
  let pos = 0;
  for (const r of all) if (r[0] >= pos) { out.push(r); pos = r[1]; }
  return out;
}
