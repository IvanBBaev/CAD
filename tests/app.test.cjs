const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const app = new vm.Script(readFileSync(path.join(__dirname, "../site/app.js"), "utf8"), {
  filename: "site/app.js",
});
const options = ["A", "B", "C", "D"].map((letter) => ({ letter, text: "Shape " + letter }));
const single = { id: 11, type: "single", text: "Pick the circle.", options, correct: ["B"] };
const multi = { id: 23, type: "multi", text: "Pick two shapes. (Choose two.)", options, correct: ["A", "C"] };

// Drive the app through its event handlers with in-memory storage and a synthetic bank.
function element() {
  const classes = new Set();
  return {
    children: [], dataset: {}, firstChild: {}, style: { setProperty() {} },
    classList: {
      add: (value) => classes.add(value),
      remove: (value) => classes.delete(value),
      contains: (value) => classes.has(value),
      toggle(value, on = !classes.has(value)) {
        if (on) classes.add(value);
        else classes.delete(value);
      },
    },
    set className(value) {
      classes.clear();
      for (const token of value.split(" ")) classes.add(token);
    },
    set innerHTML(value) { this.html = value; this.children = []; },
    get innerHTML() { return this.html ?? ""; },
    appendChild(value) { this.children.push(value); },
    contains(node) { return this === node || this.children.includes(node); },
    addEventListener(name, callback) { this["on" + name] = callback; },
    setAttribute(name, value) { this[name] = value; },
    scrollIntoView() {},
    click() { if (!this.disabled) this.onclick(); },
  };
}

async function boot(bank, storage = new Map(), random = () => 0) {
  const nodes = new Map();
  function createElement(tag) {
    const node = element();
    node.tagName = tag.toUpperCase();
    node.focus = () => { document.activeElement = node; };
    node.closest = () => ["BUTTON", "A", "SUMMARY"].includes(node.tagName) ? node : null;
    return node;
  }
  function get(id) {
    if (!nodes.has(id)) nodes.set(id, createElement(/Btn$|^gridToggle$|^homeBrand$/.test(id) ? "button" : "div"));
    return nodes.get(id);
  }
  get("incSingle").checked = get("incMulti").checked = true;
  get("gridPanel").classList.add("hidden");
  const document = { ...element(), documentElement: element(), createElement, getElementById: get };
  get.active = () => document.activeElement;
  get.press = (key, extra = {}) => {
    let prevented = false;
    const target = document.activeElement ?? get("body");
    document.onkeydown({ key, target, preventDefault() { prevented = true; }, ...extra });
    // Model the browser's native activation only when the app left the key alone.
    if (!prevented && key === "Enter" && target.tagName === "BUTTON") target.click();
    return prevented;
  };
  const localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  app.runInNewContext({
    document, localStorage, window: { addEventListener() {}, scrollTo() {} },
    fetch: async () => ({ json: async () => bank }),
    Math: Object.assign(Object.create(Math), { random }),
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {},
  });
  await new Promise(setImmediate);
  return get;
}

test("single and multiple keys load together, including numeric and four-choice hints", async () => {
  const get = await boot([
    single, multi,
    { ...multi, id: 37, text: "Select. (Choose 3.)", correct: ["D", "B", "C"] },
    { ...multi, id: 51, text: "Select. (Choose four.)", correct: ["A", "B", "C", "D"] },
  ]);
  assert.equal(get("statTotal").textContent, 4);
});

test("inconsistent keys, counts, IDs and options prevent an exam from starting", async () => {
  for (const bank of [
    [], [single, single], [{ ...single, correct: [] }], [{ ...single, correct: ["A", "B"] }],
    [{ ...multi, correct: ["A"] }], [{ ...multi, correct: ["A", "A"] }],
    [{ ...multi, correct: ["A", "J"] }], [{ ...multi, correct: ["A", "B", "C"] }],
    [{ ...multi, options: [...options, options[0]] }], [{ ...multi, type: "other" }],
    [{ ...single, text: "Pick. (Choose two.)" }],
  ]) {
    const get = await boot(bank);
    assert.match(get("screen-start").innerHTML, /Could not load questions/);
    assert.equal(get("statTotal").textContent, undefined);
  }
});

test("a multiple answer needs the exact set in any order even with the count hidden", async () => {
  for (const [chosen, expected] of [["CA", "100%"], ["A", "0%"], ["ABC", "0%"], ["AB", "0%"]]) {
    const get = await boot([multi]);
    get("startBtn").click();
    assert.doesNotMatch(get("qText").innerHTML, /Choose/);
    for (const key of chosen) get("qOptions").children.find((option) => option.dataset.letter === key).click();
    get("finishBtn").click();
    assert.equal(get("scorePct").textContent, expected, chosen);
  }
});

const letters = (get, selectedOnly = false) => get("qOptions").children
  .filter((button) => !selectedOnly || button.classList.contains("selected"))
  .map((button) => button.dataset.letter);
const pick = (get, letter) => get("qOptions").children.find((button) => button.dataset.letter === letter).click();

test("a shuffled exam resumes at the last grid jump with both option orders and answers intact", async () => {
  const storage = new Map();
  const draws = [0, 0, 0, 0, 0.6, 0.7, 0];
  const get = await boot([single, multi], storage, () => draws.shift());
  const exam = element();
  exam.dataset.mode = "exam";
  get("modeSeg").onclick({ target: { closest: () => exam } });
  get("shuffleQ").checked = get("shuffleO").checked = get("showCounts").checked = true;
  get("startBtn").click();
  assert.deepEqual(letters(get), ["B", "C", "D", "A"]);
  pick(get, "C");
  pick(get, "A");
  get("flagBtn").click();
  get("nextBtn").click();
  assert.deepEqual(letters(get), ["B", "A", "D", "C"]);
  pick(get, "D");
  pick(get, "B");
  get("gridToggle").click();
  get("grid").children[0].click();

  // Reload before either the periodic save or beforeunload can run.
  const snapshot = JSON.parse(storage.get("cad.session"));
  assert.deepEqual(snapshot.order, [23, 11]);
  assert.equal(snapshot.idx, 0);
  assert.deepEqual(snapshot.answers, { 23: ["C", "A"], 11: ["B"] });
  const resumed = await boot([single, multi], storage, () => assert.fail("resume shuffled again"));
  assert.equal(resumed("statResume").textContent, "2/2");
  resumed("resumeBtn").click();
  assert.deepEqual(JSON.parse(storage.get("cad.session")), snapshot);
  assert.equal(resumed("flagBtn")["aria-pressed"], "true");
  assert.match(resumed("qText").innerHTML, /Choose two/);
  assert.deepEqual(letters(resumed), ["B", "C", "D", "A"]);
  assert.deepEqual(letters(resumed, true), ["C", "A"]);
  resumed("nextBtn").click();
  assert.deepEqual(letters(resumed), ["B", "A", "D", "C"]);
  assert.deepEqual(letters(resumed, true), ["B"]);
  resumed("finishBtn").click();
  assert.equal(resumed("scorePct").textContent, "100%");
  assert.equal(storage.has("cad.session"), false);
});

test("incompatible saved data stays in storage without breaking the start screen", async () => {
  const valid = { mode: "exam", order: [11, 23] };
  const second = [3, 0, 2, 1];
  for (const bad of [
    { order: [] }, { order: [11, 11] }, { order: [11, 99] }, { idx: 2 },
    { answers: { 11: ["B", "A"] } }, { answers: { 23: ["A", "A"] } }, { answers: { 23: ["J"] } },
    { shuffleMap: { 11: [0, 0, 2, 3], 23: second } }, { shuffleMap: { 11: [0, 1, 2, 4], 23: second } },
    { shuffleMap: { 11: [0, 1], 23: second } }, { shuffleMap: { 23: second } },
    { flagged: [99] }, { showCounts: "false" },
  ]) {
    const raw = JSON.stringify({ ...valid, ...bad });
    const storage = new Map([["cad.session", raw]]);
    const get = await boot([single, multi], storage);
    assert.equal(get("statTotal").textContent, 2);
    assert.equal(get("resumeRow").classList.contains("hidden"), true);
    assert.equal(storage.get("cad.session"), raw);
  }
});

test("a failed start keeps an older practice session resumable", async () => {
  const legacy = { mode: "practice", order: [11, 23], answers: { 11: ["B"] } };
  const raw = JSON.stringify(legacy);
  const storage = new Map([["cad.session", raw]]);
  const get = await boot([single, multi], storage);
  get("incSingle").checked = get("incMulti").checked = false;
  get("startBtn").click();
  assert.equal(storage.get("cad.session"), raw);
  get("resumeBtn").click();
  assert.deepEqual(letters(get), ["A", "B", "C", "D"]);
  assert.match(get("feedback").innerHTML, /Correct!/);
});

test("repeated misses survive a reload, ignore skips and retire on a correct answer", async () => {
  const storage = new Map();
  const first = await boot([single, multi], storage);
  first("startBtn").click();
  pick(first, "A");
  first("finishBtn").click();
  first("finishBtn").click();
  first("newBtn").click();
  assert.equal(first("missedOnly").disabled, true);
  assert.equal(first("statAttempts").textContent, 1);
  assert.deepEqual(JSON.parse(storage.get("cad.stats")).missed, { 11: 1 });

  const get = await boot([single, multi], storage);
  get("startBtn").click();
  pick(get, "C");
  get("finishBtn").click();
  get("newBtn").click();
  assert.equal(get("missedCount").textContent, 1);
  assert.equal(get("missedOnly").disabled, false);
  get("missedOnly").checked = true;
  get("missedOnly").onchange();
  assert.equal(get("statTotal").textContent, 1);
  get("startBtn").click();
  assert.deepEqual(JSON.parse(storage.get("cad.session")).order, [11]);

  get("finishBtn").click();
  get("newBtn").click();
  assert.equal(get("missedCount").textContent, 1);
  get("startBtn").click();
  pick(get, "B");
  get("finishBtn").click();
  get("newBtn").click();
  assert.equal(get("missedOnly").disabled, true);
  assert.equal(get("missedOnly").checked, false);
  assert.equal(get("statTotal").textContent, 2);
  assert.deepEqual(JSON.parse(storage.get("cad.stats")).missed, {});
});

test("a retry counts as a new attempt but an incomplete quiz does not", async () => {
  const storage = new Map();
  const get = await boot([multi], storage);
  get("startBtn").click();
  pick(get, "C");
  get("homeBrand").click();
  assert.equal(get("missedCount").textContent, 0);
  assert.equal(storage.has("cad.stats"), false);
  get("resumeBtn").click();
  get("finishBtn").click();
  get("retryWrongBtn").click();
  pick(get, "B");
  get("finishBtn").click();
  get("newBtn").click();
  assert.equal(get("missedCount").textContent, 1);
  get("missedOnly").checked = true;
  get("incMulti").checked = false;
  get("incMulti").onchange();
  assert.equal(get("statTotal").textContent, 0);
  get("startBtn").click();
  assert.equal(storage.has("cad.session"), false);
  get("incMulti").checked = true;
  get("startBtn").click();
  assert.deepEqual(JSON.parse(storage.get("cad.session")).order, [23]);
});

test("filter before deduplication and ignore missing IDs and malformed counts", async () => {
  const other = { ...single, id: 44 };
  const old = { attempts: 6, missed: { 11: "2", 23: -4, 44: 2, 55: 2 } };
  const storage = new Map([["cad.stats", JSON.stringify(old)]]);
  const get = await boot([single, multi, other], storage);
  get("dedupe").checked = get("missedOnly").checked = true;
  get("dedupe").onchange();
  assert.equal(get("missedCount").textContent, 1);
  assert.equal(get("statTotal").textContent, 1);
  get("startBtn").click();
  assert.deepEqual(JSON.parse(storage.get("cad.session")).order, [44]);
  pick(get, "C");
  get("finishBtn").click();
  const stats = JSON.parse(storage.get("cad.stats"));
  assert.equal(stats.attempts, 7);
  assert.deepEqual(stats.missed, { 44: 2 });
});

function chooseExam(get) {
  const button = element();
  button.dataset.mode = "exam";
  get("modeSeg").onclick({ target: { closest: () => button } });
  get("startBtn").focus();
  assert.equal(get.press("Enter"), false);
  assert.equal(get.active(), get("qText"));
}

test("keyboard exam keeps native controls usable from answer selection to review", async () => {
  const get = await boot([single, multi]);
  chooseExam(get);
  assert.equal(get.press("f"), true);
  assert.equal(get("flagBtn")["aria-pressed"], "true");
  get("qOptions").children[1].focus();
  assert.equal(get.press("Enter"), false);
  assert.deepEqual(letters(get, true), ["B"]);
  assert.equal(get.active(), get("qOptions").children[1]);
  assert.equal(get.active()["aria-pressed"], "true");
  get.press("ArrowRight");
  assert.equal(get.active(), get("qText"));
  get.press("a");
  get.press("d");
  get.press("d", { repeat: true });
  assert.deepEqual(letters(get, true), ["A", "D"]);
  get("gridToggle").focus();
  get.press("Enter");
  assert.equal(get("gridToggle")["aria-expanded"], "true");
  assert.equal(get("grid").children[0]["aria-label"], "Question 1, answered, flagged");
  assert.equal(get("grid").children[1]["aria-current"], "step");
  get("grid").children[0].focus();
  get.press("Enter");
  assert.equal(get.active(), get("qText"));
  assert.deepEqual(letters(get, true), ["B"]);
  get.press("Enter");
  assert.deepEqual(letters(get, true), ["A", "D"]);
  get("finishBtn").focus();
  get.press("Enter");
  assert.equal(get("scorePct").textContent, "50%");
  assert.equal(get.active(), get("verdict"));
  get("reviewBtn").focus();
  get.press("Enter");
  assert.equal(get.active(), get("reviewList"));
  const miss = get("reviewList").children[0].children[1];
  assert.match(miss.children[0].innerHTML, /Pick two shapes/);
  assert.match(miss.children[1].innerHTML, /A\).*C\)/);
  assert.match(miss.children[2].innerHTML, /A\).*D\)/);
  get("newBtn").focus();
  get.press("Enter");
  assert.equal(get.active(), get("startBtn"));
});

test("F can be an answer and Shift+F still flags without dropping selection or focus", async () => {
  const more = [...options, { letter: "E", text: "Other" }, { letter: "F", text: "None" }];
  const get = await boot([{ ...multi, options: more }]);
  chooseExam(get);
  for (const modifier of ["ctrlKey", "metaKey", "altKey", "isComposing", "defaultPrevented"]) {
    assert.equal(get.press("f", { [modifier]: true }), false);
  }
  assert.deepEqual(letters(get, true), []);
  get("qOptions").children[5].focus();
  get.press("f");
  assert.equal(get("flagBtn")["aria-pressed"], "false");
  get.press("F", { shiftKey: true });
  assert.equal(get("flagBtn")["aria-pressed"], "true");
  assert.deepEqual(letters(get, true), ["F"]);
  assert.equal(get.active(), get("qOptions").children[5]);
  get.press("f");
  assert.deepEqual(letters(get, true), []);
  assert.equal(get.active()["aria-pressed"], "false");
});

test("Enter on Check answer reveals practice feedback without finishing", async () => {
  const get = await boot([multi]);
  get("startBtn").click();
  get.press("a");
  get.press("c");
  get("feedback").children[0].focus();
  get.press("Enter");
  assert.equal(get.active(), get("feedback"));
  assert.match(get("feedback").innerHTML, /Correct!/);
  get.press("Enter");
  assert.equal(get("scorePct").textContent, "100%");
});
