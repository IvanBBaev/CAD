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
    addEventListener(name, callback) { this["on" + name] = callback; },
    setAttribute(name, value) { this[name] = value; },
    scrollIntoView() {},
    click() { if (!this.disabled) this.onclick(); },
  };
}

async function boot(bank, storage = new Map(), random = () => 0) {
  const nodes = new Map();
  function get(id) {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  }
  get("incSingle").checked = get("incMulti").checked = true;
  get("gridPanel").classList.add("hidden");
  const document = { ...element(), documentElement: element(), createElement: element, getElementById: get };
  const localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  app.runInNewContext({
    document, localStorage, window: { addEventListener() {}, scrollTo() {} },
    fetch: async () => ({ json: async () => bank }),
    Math: Object.assign(Object.create(Math), { random }),
    setInterval: () => 1, clearInterval() {},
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
