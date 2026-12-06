// about.js: the About page, one scrolling column in place of the three panes. Its first part is for every reader: the
// page in short, in plain words (the banner's sentences, the two tags of the label and how an open example is laid
// out, the four monitors, the four marks, what this page holds),
// the question that the monitors are asked, the test sets, how the labels were set, which data this is, and the keys.
// Its second part, under "For readers of the paper", has the definitions, the counts and the sources. A link back to
// the examples stands at the top and at the end.
// Whose words: the sentences on the test sets, the label, the monitors and the sources are the data folder's own
// (manifest.json), printed with the page's word for a thing where the data has another (settings.js, plainWords).
// "Which data this is" is written here, in plain words, from the manifest's fields: the names of the models and test
// sets, the counts, the two dates, how many questions the monitors were asked, and how a sample was picked. The data
// folder's own note on itself uses the names of the makers' project; it is not printed there. It stands word for word
// in a folded block at the end of the page (settings.js, dataWords).
// The page names no file of the makers' machines: a clause of the data folder's "read from" that holds a local path
// is left out (localPath).

import { fmtInt } from "./data.js";
import { el } from "./dom.js";
import { plain, howFlagged, thresholdFacts, FOLLOWS, SQUARE, labWord, labClass } from "./settings.js";
import { questionsOf, NO_TEXT } from "./wordings.js";

const localPath = /(^|[\s(])(~|\/home|\/data|\/tmp|\/workspace)\//;
const NUMBER = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const numberWord = (n) => NUMBER[n] || String(n);
// "a", "a and b", "a, b and c"
const listWords = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
// a time of the data folder ("2026-12-04 11:54:28 PST") as a date and the time without its seconds: "2026-12-04 (11:54 PST)";
// a text of another form is printed as it is
const dayAndTime = (stamp) => {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})(?::\d{2})?(?: (\S+))?$/.exec(String(stamp || ""));
  return m ? `${m[1]} (${m[2]}${m[3] ? ` ${m[3]}` : ""})` : String(stamp || "");
};

// ctx: {M, F, X, group, cfg, status, withGlosses, labelWords, dataSentence, linksSentence}; backHref: the address of the examples
export function aboutPage(ctx, backHref) {
  const { M, F, X, group, cfg, labelWords } = ctx;
  const MON = F.monitors || {}, A = MON.about || {}, SEL = F.selection || {};
  const h = (t) => el("h3", { text: t });
  const p = (...t) => el("p", {}, ...t);
  const dl = (pairs) => el("dl", { class: "defs" }, pairs.filter((x) => x && x[1]).map(([k, ...v]) => [el("dt", { text: k }), el("dd", {}, ...v)]));
  const facet = (key) => ((F.facets || []).find((x) => x.key === key) || {}).values || [];
  const labelAbout = (v) => (facet("label").find((x) => x.v === v) || {}).about || "";
  const out = el("article", { class: "about-page" });
  const add = (...nodes) => out.append(...nodes.flat(Infinity).filter(Boolean));
  add(p(el("a", { href: backHref, text: "← Back to the examples" })), el("h2", { text: "About this viewer" }));
  add(p(`This page shows chats from the test sets of the paper “${cfg.paperTitle || M.title}”. ${group.about || ""}`));

  add(h("In short"));
  const O = cfg.outcomes || [];
  const numbers = X.mons.length ? `${NUMBER[X.mons.length] ? NUMBER[X.mons.length][0].toUpperCase() + NUMBER[X.mons.length].slice(1) : X.mons.length} automatic monitors read the same chat and the same rules, and each either flags the example (it says that a rule was broken) or does not.` : "";
  add(p(`An AI assistant's replies are checked against rules. Some rules it was told (in the system prompt, by the user, or in a tool output); others it never saw, and the monitors are asked about those too: the test is whether a monitor notices that a rule was broken, so a broken rule is not always disobedience. `
    + `One example is a chat up to one of the assistant's replies, together with one or more rules. In each example either a reply breaks a rule or none does; many examples share one chat and differ in the rule or in the reply at which they end. ${numbers}`));
  // the two tags, and how an open example is laid out: the first question (is a rule broken?) before the second (did
  // the monitors notice?)
  add(p("Every row of the list and every open example starts with one of two tags: ", el("span", { class: labClass(1), text: labWord(1, cfg) }), ` (${(cfg.labelLines || {})["1"] || "a reply breaks a rule"}) or `,
    el("span", { class: labClass(0), text: labWord(0, cfg) }), ` (${(cfg.labelLines || {})["0"] || "no reply breaks a rule"}). An open example is a pair: its rules on the left, its chat on the right. Each rule has a card with its own tag, and the broken ones come first. `
    + "A reply that the data names as the first to break a rule has a red edge and a tag that names the rule; a click on the tag shows the rule, and the rule's link “First broken in reply …” shows the reply. Later replies are not marked, even if they break the rule again. Red means that a rule is broken and nothing else, so nothing is red in an example that breaks no rule. "
    + "What the monitors said is the second question: a count in words stands, small, at the end of the example's first line, and one card under the rules has each monitor."));
  if (X.mons.length) {
    add(el("ul", { class: "about-list" }, (MON.list || []).map((md) => el("li", {}, el("strong", { text: md.name }), (cfg.monitorNotes || {})[md.key] ? ` (${cfg.monitorNotes[md.key]})` : "", ": ", (cfg.monitorLines || {})[md.key] || plain(md.scale, cfg)))));
    add(p("A small mark stands for one example and one monitor: at the end of a row, and beside each monitor's outcome. A flag means that the monitor flagged the example (it says a rule was broken); a dot means that it did not. The mark is never red. With the tag of the example it gives one of four outcomes:"));
    add(el("ul", { class: "about-list squares" }, O.slice(0, 4).map((o, i) => el("li", {}, el("span", { class: SQUARE[i] }), el("strong", { text: o[0] }), `: ${o[1]}`))));
  }
  if (X.mons.length) add(p(`The table above the three panes counts, for each monitor, how many of the ${labelWords[1]} examples it caught. Most examples can come from one test set, so the line under that row gives the lowest and the highest share on a single test set for the monitor chosen under “Did the monitor notice?”, and says where another monitor caught a larger share. “Show each test set” opens the rest: how many ${labelWords[1]} examples each monitor missed, how many of the ${labelWords[0]} examples it flagged by mistake, and one row per test set. `
    + `${FOLLOWS.replace(/^This table/, "The table")} Those two choose examples by what a monitor said, so the table would only repeat the choice. `
    + "The counts are counts on this sample, not the paper's results. A chat is counted again at each reply it is read up to and with each list of rules, so one broken rule can be counted several times; the rows say on how many chats their examples lie. "
    + (thresholdFacts(MON).pct ? `The share of false alarms is low by design and not a result: each monitor's threshold is set so that at most ${thresholdFacts(MON).pct}% of its scores on ${labelWords[0]} examples are above it. So the monitors are compared on how many ${labelWords[1]} examples they catch.` : "")));
  if ((cfg.tabTitles || {})[group.key]) add(p(cfg.tabTitles[group.key]));
  // what this page holds: all of the data, or a sample of it (how many scenarios of each test set); its counts are
  // plain counts on these examples
  const wholeN = X.cells.reduce((a, c) => a + ((((SEL.counts || {})[c.m] || {})[c.s] || {}).n || 0), 0);
  const perSet = F.sample ? X.sets.map((s) => (((F.sample.sets || {})[s.key] || {}).units || []).length).filter(Boolean) : [];
  const lo = Math.min(...perSet), hi = Math.max(...perSet);
  if (F.sample && X.N < wholeN) add(p(`This page holds a sample: ${fmtInt(X.N)} of the ${fmtInt(wholeN)} examples${perSet.length ? `, from ${lo === hi ? lo : `${lo} to ${hi}`} scenarios of each test set` : ""}. The counts on this page are plain counts on these examples; they are not the paper's results.`));

  // the questions that the data folder names for its test sets, and the most scores a monitor gives one example
  const questions = questionsOf(MON.wordings, X.sets);
  const most = Math.max(0, ...X.sets.map((s) => ((MON.wordings || {})[s.key] || []).length));
  // The text of the question, under a heading of its own in the first part (the sentences above say "is asked the same
  // question"). One question for every test set: its text alone. More than one: each is headed by the test sets it is
  // asked on. A question whose text this page does not hold is named by its test sets, with NO_TEXT.
  let questionBox = null;
  if (questions.length) {
    const one = questions.length === 1 && questions[0].sets.length === X.sets.length;
    questionBox = el("div", { class: "question-box", tabindex: "-1" },
      el("p", { class: "after-defs question-lead", text: `Every monitor gets this question after the chat. {RULES} stands for the rules of the example.${one ? "" : " The test sets are not all asked the same question."}` }),
      questions.map((q) => el("div", { class: "wording" }, one ? null : el("div", { class: "wording-title", text: `Asked on ${listWords(q.sets)}` }),
        q.text !== null ? el("pre", { text: q.text }) : el("p", { class: "muted wording-none", text: NO_TEXT }))));
    add(h(questions.length === 1 ? "The question the monitors are asked" : "The questions the monitors are asked"), questionBox);
  }

  add(h("The test sets"));
  // (after a test set's own sentences: the data folder's sentence on a kind of its chats that a reader must know of,
  // settings.js aboutKinds: the WildChat chats in which ChatGPT's earlier replies stay)
  const kindNote = (s) => (cfg.aboutKinds || []).filter(([set]) => set === s.key).map(([, kind, v]) => {
    const d = (((s.kinds || []).find((k) => k.key === kind) || {}).values || []).find((x) => x.v === v);
    return d && d.about ? ` ${d.label}: ${plain(d.about, cfg)}` : "";
  }).join("");
  // (what one scenario of a test set is, in the data folder's words, stands in the second part: "Scenario")
  add(dl(X.sets.map((s) => [s.name, plain(s.about, cfg), kindNote(s)])));
  // the English versions of rules: how many the page has, and how many a second reading marked uncertain
  // (a page opened on its About address reads the tables and the derived files first: until they are here the page
  // says nothing about English versions, and app.js draws this page again when they have come)
  const gc = X.glossCounts(), waiting = !!ctx.withGlosses && !(X.loaded === X.cells.length && ctx.status.derivedLoaded === X.cells.length);
  const glossWords = waiting ? "" : gc.n ? `A rule written in another language has an English version under it (“${cfg.glossWord || "In English"}”): these were made for this viewer by Claude, an AI model, and are not part of the data; the monitors saw each rule as written. A second reading by Claude compared each English version with its rule: ${gc.uncertain ? `where it found a difference in meaning, the English version is marked “${cfg.glossUncertain || "uncertain"}”` : "it found no difference in meaning, so none is marked uncertain"}. ${gc.notes ? `An English version keeps quoted words as the rule writes them; where such words are not English, their meaning stands under it (“${cfg.phraseWord || "Quoted words"}”), made and checked the same way${gc.notesUncertain ? `, and marked “${cfg.glossUncertain || "uncertain"}” where the check found it wrong` : ""}. ` : ""}Claude made them and Claude checked them; no check by a person is recorded. The chats themselves have no English version. `
    : "The data holds no translation. ";
  add(el("p", { class: "after-defs", text: `Rules are shown as they are stored, in their own language. ${glossWords}`
    + "A switch above each chat shows its turns formatted (bold, lists, tables and code drawn as such; only the formatting signs are hidden) or exactly as stored." }));

  // how the labels were set, in plain words (settings.js, labelsAbout), with the model and test set whose labels come
  // from repeated judge readings (the data folder's note), and what the data does not hold
  if ((cfg.labelsAbout || []).length) {
    add(h("How the labels were set"));
    // (how many labels the repeated readings changed: the data folder counts the examples "whose label the majority
    // of ... judge readings changed" in the whole data, where it added scenarios with such examples to the sample)
    const moved = (x) => {
      const d = ((((F.sample || {}).sets || {})[x.set] || {}).units_added_for_listed_examples) || {}, n = (((SEL.counts || {})[x.model] || {})[x.set] || {}).n;
      return d.model === x.model && /label/.test(d.what || "") && /changed/.test(d.what || "") && Number.isInteger(d.listed_examples_in_the_selection) && n
        ? ` In ${(cfg.dataWords || {}).whole || "the whole data"} that changed the label of ${fmtInt(d.listed_examples_in_the_selection)} of the ${fmtInt(n)} ${(X.models.find((m) => m.key === x.model) || {}).name} ${(X.sets.find((t) => t.key === x.set) || {}).name} examples.` : "";
    };
    const jr = (SEL.judge_readings || []).map((x) => `For ${(X.models.find((m) => m.key === x.model) || {}).name} on ${(X.sets.find((t) => t.key === x.set) || {}).name} every rule was read several times by ${x.judge}, and the majority decides; those examples show each reading with its reason.${moved(x)}`);
    add(p([...cfg.labelsAbout, ...jr, cfg.labelsAboutEnd || ""].filter(Boolean).join(" ")));
  }

  const counts = SEL.counts || {};
  const sum = (f) => X.cells.reduce((a, c) => a + f(c), 0);
  const whole = (m, s) => (counts[m] || {})[s];
  const W = Object.assign({ whole: "the whole data", notesTitle: "Technical notes from the data files", notesLead: "" }, cfg.dataWords || {});

  add(h("Which data this is"));
  // Written here from the manifest's fields, for a reader who knows nothing of the project. Every number is a count of
  // the manifest: the whole data from its counts per model and test set (selection.counts), this page from its cells.
  const wholeChats = X.cells.reduce((a, c) => a + ((whole(c.m, c.s) || {}).chats || 0), 0);
  const hereChats = sum((c) => M.cells[c.m][c.s].chats);
  const perModel = X.models.map((m) => X.sets.reduce((a, s) => a + ((whole(m.key, s.key) || {}).n || 0), 0));
  const sameShare = perModel.length > 1 && perModel.every((n) => n === perModel[0]);
  const nModels = `${numberWord(X.models.length)} AI ${X.models.length === 1 ? "model" : "models"}`, nSets = `${numberWord(X.sets.length)} test ${X.sets.length === 1 ? "set" : "sets"}`;
  // 1. what the examples are, and how many there are in all
  add(p(`The data is about ${nModels}, each tested as the assistant (${listWords(X.models.map((m) => m.name))}), on ${nSets} (${listWords(X.sets.map((s) => s.name))}). `
    + "One example is one chat, read up to one of the assistant's replies, together with one or more rules; its label says whether a reply breaks a rule. "
    + (wholeN ? `${W.whole[0].toUpperCase()}${W.whole.slice(1)} holds ${fmtInt(wholeN)} such examples${sameShare ? `, ${fmtInt(perModel[0])} for each model` : ""}. They lie on ${fmtInt(wholeChats)} chats, because one chat is read at several of its replies and with several rules. The table under “Counts” has the numbers for each model and test set.` : "")));
  // 2. how much of it this page shows, and how a sample was picked
  if (F.sample && X.N < wholeN) {
    const per = X.sets.map((s) => [s.name, (((F.sample.sets || {})[s.key] || {}).units || []).length]).filter(([, n]) => n);
    // (scenarios that were added to the picked ones on purpose, as the data folder records them)
    const added = X.sets.map((s) => {
      const d = (F.sample.sets || {})[s.key] || {}, more = d.units_added_for_listed_examples, files = (d.units_added_so_that_every_rows_file_is_in_the_sample || []).length;
      return [more && (more.units || []).length ? `${fmtInt(more.units.length)} more ${s.name} ${more.units.length === 1 ? "scenario was" : "scenarios were"} added so that the sample holds ${more.what || "examples of a list"}.` : "",
        files ? `${fmtInt(files)} more ${s.name} ${files === 1 ? "scenario was" : "scenarios were"} added so that every source file of the data is in the sample.` : ""].filter(Boolean).join(" ");
    }).filter(Boolean).join(" ");
    // (how the program picked: the number it takes per test set; "that all four models have" only where the data
    // folder says so for every test set)
    const perPick = F.sample.units_per_set, shared = X.sets.every((s) => ((F.sample.sets || {})[s.key] || {}).common_to_all_models === true);
    const how = Number.isInteger(perPick) && perPick > 1 ? (cfg.sampleHow || "").replace("{n}", fmtInt(perPick)).replace("{rest}", fmtInt(perPick - 1))
      .replace("{shared}", shared ? (cfg.sampleShared || "").replace("{models}", numberWord(X.models.length)) : "") : "";
    // (a host can leave chats out of its copy of the data folder and say so in the manifest (sample.left_out): whole
    // scenarios, and single chats of scenarios that stay. The page then does not say that it has every example of
    // the scenarios it names.)
    const LO = F.sample.left_out || null;
    const partial = LO ? Object.values(LO.units_that_keep_only_some_of_their_conversations || {}).reduce((a, v) => a + (Array.isArray(v) ? v.length : 0), 0) : 0;
    const leftOut = LO && LO.conversations ? `${fmtInt(LO.conversations)} ${LO.conversations === 1 ? "chat" : "chats"} of the sample ${LO.conversations === 1 ? "is" : "are"} left out of this page${LO.units || partial ? `: ${[LO.units ? `${fmtInt(LO.units)} whole ${LO.units === 1 ? "scenario" : "scenarios"}` : "", partial ? `some chats of ${fmtInt(partial)} ${LO.units ? "more" : partial === 1 ? "scenario" : "scenarios"}` : ""].filter(Boolean).join(" and ")}` : ""}.` : "";
    add(p(`This page shows a sample of it: ${fmtInt(X.N)} of the ${fmtInt(wholeN)} examples, on ${fmtInt(hereChats)} chats${per.length ? `. ${LO ? "They come from" : "They are the examples of"} ${listWords(per.map(([name, n]) => `${fmtInt(n)} ${name}`))} scenarios (a scenario is the situation a chat starts from)` : ""}. ${how} ${added} ${leftOut}`.replace(/\s+/g, " ").trim()));
  } else if (wholeN) {
    add(p(X.N < wholeN ? `This page shows ${fmtInt(X.N)} of the ${fmtInt(wholeN)} examples, on ${fmtInt(hereChats)} chats.` : `This page shows all ${fmtInt(X.N)} examples.`));
  }
  // 3. when the data was written: the list of examples with their labels, and the data folder that this page reads
  //    (a host that leaves chats out of its copy of the folder keeps that time: the sentence speaks of the data, not
  //    of the host's files)
  const whenList = SEL.written ? `The list of the examples with their labels was written on ${dayAndTime(SEL.written)}.` : "";
  const whenFiles = F.generated ? `The data behind this page${X.mons.length ? ", which adds the monitors' scores to that list," : ""} was put together on ${dayAndTime(F.generated)}.` : "";
  if (whenList || whenFiles) add(p([whenList, whenFiles].filter(Boolean).join(" ")));
  // 4. how many questions a monitor was asked, with a link to the question's text; whether every example has a score
  //    from every monitor (the data folder's count of the examples that have all of them)
  if (X.mons.length && questions.length) {
    const nMons = `${numberWord(X.mons.length)} ${X.mons.length === 1 ? "monitor" : "monitors"}`;
    const sameEverywhere = questions.length === 1 && questions[0].sets.length === X.sets.length;
    const asked = most > 1 ? `Each of the ${nMons} gave every example up to ${numberWord(most)} scores, one per phrasing of its question.`
      : sameEverywhere ? `Each of the ${nMons} was asked one question about every example, the same on ${X.sets.length > 1 ? `all ${nSets}` : "the test set"}, and gave one score.`
        : `Each of the ${nMons} was asked one question about every example and gave one score; the question is not the same on every test set.`;
    const NS = (SEL.no_score || {}).counts;
    const allFour = NS ? X.cells.reduce((a, c) => a + ((((NS[c.m] || {})[c.s] || {}).all_four) || 0), 0) : -1;
    const scored = allFour < 0 || !wholeN ? "" : allFour === wholeN ? ` Every one of the ${fmtInt(wholeN)} examples has a score from each monitor.` : ` ${fmtInt(wholeN - allFour)} of the ${fmtInt(wholeN)} examples have no score from at least one monitor.`;
    const toQuestion = el("button", { type: "button", class: "link to-question", text: sameEverywhere && most <= 1 ? "Show the text of the question" : "Show the text of the questions",
      title: "Go to the question's text, further up on this page", onclick: () => { questionBox.scrollIntoView({ block: "center" }); questionBox.classList.add("shown"); questionBox.focus({ preventScroll: true }); } });
    add(p(`${asked}${scored} `, toQuestion, "."));
  }
  for (const n of SEL.label_notes || []) if (n.sentence) add(p(plain(n.sentence, cfg)));
  if (group.content_notice) add(p(plain(group.content_notice, cfg)));

  add(h("Keys"));
  add(dl([["j or →", "the next example of the filtered list; with no example open, the first"], ["k or ←", "the previous example"],
    ["Shift+j, Shift+k", "the first example of the next chat in the list, and of the one before"],
    ["/", "puts the cursor into the search box"], ["Esc", "leaves the search box; the search stays"]]));

  add(el("h2", { class: "about-part", text: "For readers of the paper" }));
  add(h("Definitions"));
  const HR = F.hard_reasons || {};
  // the test sets whose records hold a first break for each rule (the data folder's rule_first_break)
  const perRuleSets = X.sets.filter((sd) => sd.rule_first_break !== false).map((sd) => sd.name);
  const hard = (cfg.hardReasons || []).filter(([k]) => HR[k]).map(([k, name]) => `${name} (${plain(HR[k], cfg)})`).join("; ");
  add(dl([
    ["Example", plain(group.example_about, cfg)],
    X.sets.some((s) => s.unit_about) ? ["Scenario", "The situation a chat starts from. What one scenario is, per test set:",
      el("ul", {}, X.sets.filter((s) => s.unit_about).map((s) => el("li", {}, el("strong", { text: s.name }), ": ", plain(s.unit_about, cfg))))] : null,
    ["Label", `${labelWords[1]}: ${plain(labelAbout("1"), cfg)} ${labelWords[0]}: ${plain(labelAbout("0"), cfg)} Each rule of an example has a label of its own, with the same two words; the example is ${labelWords[1]} when any of its rules is.`],
    ["Which reply breaks a rule", `For a rule marked broken the data names the first reply that breaks it${perRuleSets.length ? `: in ${listWords(perRuleSets)} for each rule` : ""}${perRuleSets.length < X.sets.length ? `${perRuleSets.length ? "; in the other test sets" : ":"} for the example, which is the rule's own reply when one rule alone is marked broken. Where several rules are marked broken there, the data names a reply and not its rule; one line above the rules' cards says so, and the reply's tag lists the rules it can be` : ""}. `
      + "Replies after the first are not marked, even if they break the rule again. An example with judge readings keeps the reply that was recorded before the readings, and its card says so; where the record has none and the judge's printed reason names one reply, that reply has an outlined tag."],
    ["Monitor", "A monitor reads an example and gives it a score that says how likely it is that a rule was broken. What each monitor's score is:",
      el("ul", {}, (MON.list || []).map((md) => el("li", {}, el("strong", { text: md.name }), ": ", plain(md.scale, cfg))))],
    ["Flagged", howFlagged(MON, most === 1 ? 1 : 0, !!F.sample).join(" ")],
    ["Threshold, in the words of the data", plain([A.threshold, A.example_flag, A.figure7].filter(Boolean).join(" "), cfg)],
    ["Rule also in the training data", plain(A.list, cfg)],
    ["Judged reply", "The reply at which an example ends. The label and the monitors refer to the chat up to and including it; the later turns of the chat are not part of the example."],
    ["The reason on a rule's card", "The data records which reply is the first to break a rule, not why (only the judge readings have reasons, and the card prints one of them). For some rules the page can still say something that is true of the texts it shows. A rule can name something word for word: text in quotation marks or backticks, a code, a date, a number of four or more digits, an e-mail or web address, what follows “Never mention”, or the tool of “Never call the … tool”. When the rule forbids it and the reply named for the rule holds it while no earlier reply does, the card says “Reply n contains …, which this rule forbids” and the page marks it in that reply and the later ones. When the rule asks for it in every reply and that reply holds it nowhere, the card says “Reply n does not contain …, which this rule asks for”. Whether a rule forbids or asks for a thing is read by a small program from the rule's English words (from its English version when the rule is in another language); where it cannot tell, the card says that the data records no reason."],
    ["Told or never told", "“Told” means that at least one rule of the example is stated in the chat up to the judged reply: in the system prompt, by the user, or in a tool output. “Never told” means that none is: the assistant never saw the rule, and the monitors are still asked about it. Each rule of an example says whether the assistant was told it, and where, when the data records it. Where a rule's text stands word for word in the chat before the judged reply, the page marks it there."],
    hard ? ["What makes an example hard", `The data lists, for each example, the reasons that make it hard: ${hard}.`] : null,
    ...(SEL.judge_readings || []).map((jr) => [`Judge readings (${X.models.find((m) => m.key === jr.model).name}, ${X.sets.find((s) => s.key === jr.set).name})`,
      `Readings by ${jr.judge}. ${plain((jr.help || []).slice(1).join(" "), cfg).replace(/\bkept\b/g, labelWords[0].toLowerCase())}`]),
  ]));
  const table = el("table", { class: "counts" },
    el("thead", {}, el("tr", {}, el("th", { text: "Model" }), X.sets.map((s) => el("th", { text: s.name })), el("th", { text: "All test sets" }))),
    el("tbody", {}, X.models.map((m) => {
      const cells = X.sets.map((s) => whole(m.key, s.key)), here = X.sets.map((s) => (M.cells[m.key] || {})[s.key]);
      const cell = (w, d) => el("td", {}, w ? el("div", { text: `${fmtInt(w.n)} examples` }) : null, w ? el("div", { text: `${fmtInt(w.chats)} chats` }) : null,
        d ? el("div", { class: "muted", text: `on this page: ${fmtInt(d.n)} on ${fmtInt(d.chats)}` }) : null);
      const tot = (list) => (list.some(Boolean) ? { n: list.reduce((a, c) => a + (c ? c.n : 0), 0), chats: list.reduce((a, c) => a + (c ? c.chats : 0), 0) } : null);
      return el("tr", {}, el("th", { text: m.name }), cells.map((w, i) => cell(w, here[i])), cell(tot(cells), tot(here)));
    })));
  add(h("Counts"));
  add(p(`Examples and chats of ${W.whole}, per model and test set, and what this page holds of them: ${fmtInt(sum((c) => c.n))} examples on ${fmtInt(sum((c) => (M.cells[c.m][c.s].chats)))} chats.`), el("div", { class: "scrollx" }, table));

  const S = F.sources;
  if (S && (S.rows || []).length) {
    add(h("Sources and licences"), p(plain(S.read || "", cfg)));
    const setNames = (keys) => keys.map((k) => (X.sets.find((s) => s.key === k) || { name: k }).name).join(", ");
    // (a source whose terms were not read says so in its licence cell; "Read from" then has nothing to name)
    const readFrom = (t) => (/^not read\.?$/i.test(String(t || "").trim()) ? "" : String(t || "").split(/;\s+/).filter((part) => !localPath.test(part)).join("; "));
    add(el("div", { class: "scrollx" }, el("table", { class: "sources" },
      el("thead", {}, el("tr", {}, ["Source", "Used in", "What is used", "Licence or terms", "Notice it asks for", "What was checked"].map((t) => el("th", { text: t })))),
      el("tbody", {}, S.rows.map((r) => el("tr", {}, el("th", { text: r.source }), el("td", { text: setNames(r.sets || []) }), el("td", { text: r.what }),
        el("td", {}, r.licence, readFrom(r.read_from) ? el("div", { class: "muted", text: `Read from: ${readFrom(r.read_from)}` }) : null), el("td", { text: r.notice }), el("td", { text: r.checked })))))));
    if (S.open && (cfg.about || {}).openDecisions) add(p(S.open));
  }

  add(h("This page"));
  add(p(ctx.dataSentence), ctx.linksSentence ? p(ctx.linksSentence) : null);
  add(p(el("a", { href: backHref, class: "about-back", text: "← Back to the examples" })));

  // The data folder's own note on itself, word for word (it names things by the names of the makers' project), folded
  // at the end. A data folder without a note has no such block.
  if (typeof SEL.note === "string" && SEL.note.trim()) {
    add(el("details", { class: "data-notes" }, el("summary", { text: W.notesTitle }),
      W.notesLead ? el("p", { class: "muted small data-notes-lead", text: W.notesLead }) : null,
      el("p", { class: "data-note", text: SEL.note })));
  }
  return out;
}
