/* ===== CAD Practice Exam — application logic ===== */
(() => {
  "use strict";

  const LS = {
    stats: "cad.stats",
    session: "cad.session",
    theme: "cad.theme",
    letterMode: "cad.letterMode",
  };

  /** @type {Array} full question bank */
  let BANK = [];
  let revisions = new Map();

  // A compact change detector, computed once per load. Do not copy prompts
  // or answer keys into the saved quiz. Key order within a multi-select is immaterial.
  function questionRevision(q) {
    const parts = [q.options.map(({ letter, text }) => [letter, text]), [...q.correct].sort(), q.image];
    const text = JSON.stringify([q.id, q.type, q.text, ...parts]);
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return text.length + "-" + (hash >>> 0);
  }

  /** runtime session state */
  let S = null;
  let timerInt = null;

  // ---------- helpers ----------
  const $ = (id) => document.getElementById(id);
  // A denied storage read can throw before the first question loads. Switch
  // only the affected key to memory so a quota error on scores cannot strand
  // a session or make an older value appear on the next screen.
  const recent = new Map();
  // Capture the last known durable value once, before the first failed
  // write or read. Only an explicit retry can leave tab-only mode.
  const temporary = new Map();
  const dirty = new Set();

  function useMemory(key) {
    temporary.set(key, recent.get(key) ?? null);
    $("storageNotice").hidden = false;
    $("storageStatus").hidden = true;
    $("storageStatus").textContent = "";
  }

  function readSaved(key) {
    if (!temporary.has(key)) {
      try { recent.set(key, localStorage.getItem(key)); }
      catch { useMemory(key); }
    }
    return recent.get(key) ?? null;
  }

  function persist(key, value) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }

  function writeSaved(key, value) {
    if (!temporary.has(key)) {
      try { persist(key, value); }
      catch { useMemory(key); }
    }
    recent.set(key, value);
    if (temporary.has(key)) dirty.add(key);
  }

  // A tab may have finished the same quiz while this one was offline.
  // Never apply that grade twice once the change is visible again.
  function canRecordScore() {
    if (!canSaveQuiz()) return false;
    if (temporary.has(LS.session)) {
      try {
        const current = localStorage.getItem(LS.session);
        if (current !== savedQuiz && current !== temporary.get(LS.session)) return stopSavingQuiz();
      } catch { /* Scores may still be readable independently. */ }
    }
    if (temporary.has(LS.stats)) {
      try {
        if (gradedInStorage(attemptId)) return stopSavingQuiz();
      } catch { /* Keep grading in this tab while storage is unavailable. */ }
    }
    return true;
  }

  // A retry can recover one key while another still has two different versions.
  const conflicts = new Map();
  const versions = [
    [LS.session, "browserSessionBtn", "quiz"],
    [LS.stats, "browserScoresBtn", "score history"],
    [LS.theme, "browserThemeBtn", "theme"],
    [LS.letterMode, "browserLettersBtn", "keyboard setting"],
  ];

  function showStorageChoices() {
    $("storageChoices").hidden = !!S || !BANK.length || conflicts.size === 0;
    for (const [key, button] of versions) $(button).hidden = !conflicts.has(key);
  }

  function adoptSaved(key, value) {
    recent.set(key, value);
    if (key === LS.theme) applyTheme(value || "dark", false);
    if (key === LS.letterMode) applyLetterMode(value);
  }

  for (const [key, button, label] of versions) {
    $(button).onclick = () => {
      if (S || !BANK.length || !conflicts.has(key)) return;
      const saved = conflicts.get(key);
      const local = recent.get(key);
      const action = saved === null ? "The browser copy was removed." : "Use the browser copy?";
      if (!confirm(action + " Discard the unsaved " + label + " in this tab?")) return;
      const status = $("storageStatus");
      let current;
      try { current = localStorage.getItem(key); }
      catch {
        status.textContent = "Cannot read the browser copy. Your changes stayed in this tab.";
        status.hidden = false;
        status.focus();
        return;
      }
      let message;
      if (S || conflicts.get(key) !== saved || recent.get(key) !== local || current !== saved) {
        message = "The " + label + " changed again. Try saving again before choosing a version.";
      } else {
        dirty.delete(key);
        temporary.delete(key);
        adoptSaved(key, saved);
        message = saved === null ? "The local " + label + " was discarded."
          : "Using the browser version of your " + label + ".";
      }
      conflicts.delete(key);
      showStorageChoices();
      if (!S) refreshStartStats();
      $("storageNotice").hidden = temporary.size === 0;
      status.hidden = false;
      status.textContent = message;
      status.focus();
    };
  }

  $("storageRetryBtn").onclick = () => {
    conflicts.clear();
    for (const [key, original] of temporary) {
      try {
        const stored = localStorage.getItem(key);
        if (dirty.has(key)) {
          const value = recent.get(key) ?? null;
          if (key === LS.session && stored !== null && value !== null) {
            // Another tab can have saved the grade without being able to
            // remove the old session. Its bytes alone do not prove ownership.
            const id = storedAttempt(value, "attemptId");
            if (id && id === storedAttempt(stored, "attemptId") && gradedInStorage(id)) {
              if (attemptId === id) stopSavingQuiz();
              conflicts.set(key, stored);
              continue;
            }
          }
          if (stored !== value) {
            if (stored !== original) {
              conflicts.set(key, stored);
              continue;
            }
            persist(key, value);
          }
          dirty.delete(key);
        } else {
          adoptSaved(key, stored);
        }
        temporary.delete(key);
      } catch {
        // Leave this key in memory. Other keys can recover independently.
      }
    }
    if (BANK.length && !S) refreshStartStats();
    const status = $("storageStatus");
    status.hidden = false;
    $("storageNotice").hidden = temporary.size === 0;
    showStorageChoices();
    status.textContent = conflicts.size
      ? "Saved data changed elsewhere. Your changes stayed in this tab. Choose a version on the start screen."
      : temporary.size
        ? "Some changes still cannot be saved. Keep this tab open."
        : "Browser storage is available. Your changes are saved.";
    if (!temporary.size) status.focus();
  };

  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    // Buttons default to type="submit"; force "button" so a click can never
    // trigger an implicit form submission / page reload.
    if (tag === "button") e.type = "button";
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  const escapeHtml = (s) =>
    String(s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const fmtTime = (sec) => {
    const m = Math.floor(sec / 60), s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };
  const sameSet = (a, b) =>
    a.length === b.length && b.every((x) => a.includes(x));

  const PASS_MARK = 70, REVIEW_MARK = 55;
  // Do not turn a wrong answer into a perfect score, hide the only
  // correct answer, or round an attempt up into another verdict.
  function displayPercent(value) {
    const rounded = Math.round(value);
    if (value > 0 && value < 1) return Number(value.toPrecision(1));
    if (value < rounded && [REVIEW_MARK, PASS_MARK, 100].includes(rounded)) {
      return Math.floor(value * 10) / 10;
    }
    return rounded;
  }

  // Older histories protected only the pass mark. Keep their recorded
  // percentages and accept a breakdown only if it matches either display.
  function scoreMatches(value, pct) {
    return displayPercent(value) === pct ||
      ([0, 1, REVIEW_MARK, 100].includes(pct) && Math.round(value) === pct);
  }

  // The key must agree with the printed selection count, even when the hint is hidden.
  const HINT_RE = /\s*\(\s*(?:choose|select)\b([^)]*)\)\s*\.?\s*$/i;
  const COUNTS = "one two three four five six seven eight nine ten".split(" ");

  function selectionCount(prompt) {
    const first = prompt.trim().match(/^(?:choose|select)\s+(\w+)\b/i)?.[1].toLowerCase();
    const tokens = COUNTS.includes(first) || /^\d+$/.test(first) ? [first] : [];
    for (let hint; (hint = prompt.match(HINT_RE)); prompt = prompt.slice(0, hint.index)) {
      tokens.push(hint[1].trim().toLowerCase().replace(/\.$/, "").trim());
    }
    let count = null;
    for (const token of tokens) {
      const value = /^(?:[1-9]|10)$/.test(token) ? Number(token) : COUNTS.indexOf(token) + 1;
      if (!value || (count !== null && value !== count)) return NaN;
      count = value;
    }
    return count;
  }

  // Match the whitespace a learner sees on the buttons. Keep case
  // and the original question text, keys and shuffle order intact.
  const displayedLabel = (label) => label.trim().replace(/[ \t\r\n]+/g, " ");

  function validateBank(questions) {
    if (!Array.isArray(questions) || !questions.length) {
      throw new Error("The question bank is empty or invalid.");
    }
    const ids = new Set();
    for (const q of questions) {
      if (!Number.isSafeInteger(q?.id) || q.id < 1 || ids.has(q.id)) {
        throw new Error("Question IDs must be unique positive integers.");
      }
      ids.add(q.id);
      if (typeof q.text !== "string" || !q.text.trim() || !Array.isArray(q.options) || q.options.length < 2) {
        throw new Error(`Question #${q.id} needs a stem and at least two options.`);
      }
      // Rendering encodes each path component. A lone surrogate would throw
      // after the exam had already started, instead of offering a bank retry.
      if (q.image != null && (typeof q.image !== "string" || /[\uD800-\uDFFF]/u.test(q.image))) {
        throw new Error(`Question #${q.id} has an invalid illustration reference.`);
      }
      const letters = new Set();
      for (const option of q.options) {
        if (typeof option?.letter !== "string" || !/^[A-J]$/.test(option.letter) || letters.has(option.letter)
            || option.letter !== String.fromCharCode(65 + letters.size)
            || typeof option.text !== "string" || !option.text.trim()) {
          throw new Error(`Question #${q.id} has a missing or invalid option.`);
        }
        letters.add(option.letter);
      }
      if (!Array.isArray(q.correct) || q.correct.some((key) => !letters.has(key))
          || new Set(q.correct).size !== q.correct.length) {
        throw new Error(`Question #${q.id} has an invalid answer key.`);
      }
      const keyedLabels = new Set(q.options
        .filter((option) => q.correct.includes(option.letter))
        .map((option) => displayedLabel(option.text)));
      if (q.options.some((option) => !q.correct.includes(option.letter) && keyedLabels.has(displayedLabel(option.text)))) {
        throw new Error(`Question #${q.id} marks identical choices differently.`);
      }
      const expected = selectionCount(q.text);
      const count = q.correct.length;
      const valid = q.type === "single" ? count === 1 : q.type === "multi" && count >= 2;
      if (!valid || (expected !== null && count !== expected)) {
        throw new Error(`Question #${q.id} has an inconsistent selection count.`);
      }
    }
    return questions;
  }

  function withoutHints(text) {
    let hint;
    while ((hint = text.match(HINT_RE))) text = text.slice(0, hint.index);
    return text;
  }

  // Question text as shown to the user: the answer-count hint is hidden unless
  // the current session opted in via the "Show number of correct answers" box.
  const displayText = (q) =>
    S && S.showCounts ? q.text : withoutHints(q.text);

  // Topic detection uses only the normalized stem, never the answer choices.
  const normKey = (q) =>
    withoutHints(q.text).toLowerCase().replace(/\s+/g, " ").trim();

  function illustrationKey(image) {
    if (!image) return "";
    // Encode literal filename characters as renderImage does before the
    // browser resolves relative segments against the current document.
    const src = image.split("/").map(encodeURIComponent).join("/");
    try {
      return new URL(src, document.baseURI).href;
    } catch {
      // An unresolvable reference must not prevent the quiz from opening.
      return src;
    }
  }

  // A repeated stem may refer to a different set of choices. Associate
  // each option with its own verdict before ignoring the lettering order.
  function duplicateKey(q) {
    const choices = q.options.map((option) =>
      JSON.stringify([displayedLabel(option.text), q.correct.includes(option.letter)])
    ).sort();
    // The same prompt and choices can refer to different diagrams.
    return JSON.stringify([normKey(q), q.type, illustrationKey(q.image), choices]);
  }

  function dedupeQuestions(pool) {
    const seen = new Set();
    return pool.filter((q) => {
      const k = duplicateKey(q);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove("show"), 1800);
  }

  // ---------- persistence ----------
  const score = (p) => Number.isFinite(p) && p >= 0 && p <= 100;
  const validTime = (t) => Number.isSafeInteger(t) && t >= 0 && Number.isFinite(new Date(t).getTime());
  // A history is a consecutive series ending at the last attempt. Stop at
  // a damaged entry so a score can never acquire another attempt's date.
  function latestValid(values, limit, accepts) {
    if (!Array.isArray(values)) return [];
    let start = values.length;
    while (start && values.length - start < limit && accepts(values[start - 1])) start--;
    return values.slice(start);
  }

  // Key the optional breakdown by lifetime attempt number. Clients that
  // only append percentages must not move old counts to a newer result.
  function readTallies(rows, history, attempts) {
    const valid = {};
    if (!rows || typeof rows !== "object" || Array.isArray(rows)) return valid;
    history.forEach((pct, i) => {
      const id = attempts - history.length + i + 1;
      const row = rows[id];
      if (!Array.isArray(row) || row.length !== 3 ||
          !row.every((value) => Number.isSafeInteger(value) && value >= 0)) return;
      const [correct, wrong, skipped] = row;
      const graded = correct + wrong;
      const total = graded + skipped;
      if (!total || !Number.isSafeInteger(total * 100)) return;
      if (scoreMatches(graded ? correct * 100 / graded : 0, pct)) valid[id] = row;
    });
    return valid;
  }

  const loadStats = (raw = readSaved(LS.stats)) => {
    let saved;
    try { saved = JSON.parse(raw); }
    catch { return {}; }
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    const attempts = Number.isSafeInteger(saved.attempts) && saved.attempts >= 0 &&
      saved.attempts < Number.MAX_SAFE_INTEGER ? saved.attempts : 0;
    const history = latestValid(saved.history, 30, score);
    const histAt = latestValid(saved.histAt, history.length, validTime);
    const retained = history.length === 30 ? saved.history.length : history.length;
    const clean = { attempts: Math.max(attempts, retained), history, histAt };
    const tallies = readTallies(saved.tallies, history, clean.attempts);
    if (Object.keys(tallies).length) clean.tallies = tallies;
    if (clean.attempts > history.length) {
      if (score(saved.best)) clean.best = saved.best;
      if (score(saved.worst)) clean.worst = saved.worst;
    }
    if (history.length) {
      clean.best = Math.max(clean.best ?? 0, ...history);
      clean.worst = Math.min(clean.worst ?? 100, ...history);
      clean.lastPct = history.at(-1);
    }
    const topics = readTopicHistory(saved.topicHistory, clean.tallies);
    if (Object.keys(topics).length) clean.topicHistory = topics;
    clean.missed = recordedMisses(saved);
    return clean;
  };
  function counterRevisions(stats) {
    const ids = Object.keys(stats.missed || {});
    if (!ids.length) return undefined;
    return Object.fromEntries(ids.map((id) => [id, revisions.get(Number(id))]));
  }
  function encodeStats(stats) {
    return JSON.stringify({ ...stats, questionVersions: counterRevisions(stats) });
  }

  // A retired question cannot pass the current bank check. Validate its ID,
  // revision and counter before dropping it, then check every retained row.
  function readHistoryFile({ stats, questionRevisions: tags }) {
    if (tags === undefined) return { stats: historyStats(stats) };
    const counters = stats?.missed;
    if (!tags || typeof tags !== "object" || Array.isArray(tags) ||
        !counters || typeof counters !== "object" || Array.isArray(counters) ||
        Object.keys(tags).length !== Object.keys(counters).length) return {};
    const kept = {};
    let changed = 0, retired = 0;
    for (const [id, row] of Object.entries(counters)) {
      const number = Number(id);
      if (!Number.isSafeInteger(number) || number < 1 || String(number) !== id ||
          typeof tags[id] !== "string" || !/^\d+-\d+$/.test(tags[id]) ||
          (row !== 1 && row !== 2)) return {};
      if (!revisions.has(number)) retired++;
      else if (revisions.get(number) !== tags[id]) changed++;
      else kept[id] = row;
    }
    return { stats: historyStats({ ...stats, missed: kept }), changed, retired };
  }
  const saveStats = (s) => writeSaved(LS.stats, encodeStats(s));

  // The backup contains only completed results. Never copy a session or unknown fields.
  function historyStats(stats) {
    if (!stats || typeof stats !== "object") return null;
    const { attempts, history, histAt = [], best, worst } = stats;
    if (!Array.isArray(history) || !history.length || history.length > 30 || !history.every(score)) return null;
    if (!Number.isSafeInteger(attempts) || attempts < history.length || attempts >= Number.MAX_SAFE_INTEGER) return null;
    if (!score(best) || !score(worst) || best < Math.max(...history) || worst > Math.min(...history)) return null;
    if (attempts === history.length && (best !== Math.max(...history) || worst !== Math.min(...history))) return null;
    if (!Array.isArray(histAt) || histAt.length > history.length ||
        !histAt.every(validTime)) return null;
    const missed = recordedMisses({ missed: stats.missed });
    if (stats.missed !== undefined && (!stats.missed || typeof stats.missed !== "object" ||
        Array.isArray(stats.missed) || Object.keys(missed).length !== Object.keys(stats.missed).length)) return null;
    const clean = { attempts, best, worst, history, histAt, lastPct: history[history.length - 1], missed };
    if (stats.tallies !== undefined) {
      const rows = stats.tallies;
      if (!rows || typeof rows !== "object" || Array.isArray(rows)) return null;
      clean.tallies = readTallies(rows, history, attempts);
      if (Object.keys(clean.tallies).length !== Object.keys(rows).length) return null;
    }
    if (stats.topicHistory !== undefined) {
      const topics = stats.topicHistory;
      if (!topics || typeof topics !== "object" || Array.isArray(topics)) return null;
      clean.topicHistory = readTopicHistory(topics, clean.tallies);
      if (Object.keys(clean.topicHistory).length !== Object.keys(topics).length) return null;
    }
    return clean;
  }

  $("historyExport").onclick = () => {
    const status = $("historyStatus");
    const stats = historyStats(loadStats());
    if (!stats) {
      status.textContent = "No valid completed history to download.";
      return;
    }
    const json = JSON.stringify({ app: "CAD", version: 1, stats, questionRevisions: counterRevisions(stats) });
    const link = $("historyDownload");
    link.href = "data:application/json;charset=utf-8," + encodeURIComponent(json);
    link.click();
    link.removeAttribute("href");
    status.textContent = "History download requested.";
  };

  // A file provider can take longer than a trip back to the start screen.
  // A late resolution must not touch the controls or result of a later read.
  const pendingImports = new Set();
  function beginImport(input, status, button, option) {
    input.disabled = true;
    if (option) option.disabled = true;
    button.hidden = false;
    status.textContent = "Reading file…";
    function finish() {
      if (!pendingImports.delete(cancel)) return;
      input.value = "";
      input.disabled = false;
      if (option) option.disabled = false;
      button.hidden = true;
      button.onclick = null;
    }
    function cancel(manual) {
      if (!pendingImports.has(cancel)) return;
      finish();
      status.textContent = manual ? "Import cancelled."
        : "The page changed. Choose the file again to import.";
      if (manual) input.focus();
    }
    pendingImports.add(cancel);
    button.onclick = () => cancel(true);
    return { active: () => pendingImports.has(cancel), finish };
  }

  function cancelImports() {
    for (const cancel of pendingImports) cancel(false);
  }

  $("historyFile").onchange = async () => {
    const input = $("historyFile");
    const file = input.files[0];
    if (!file || input.disabled) return;
    const status = $("historyStatus");
    const pending = beginImport(input, status, $("cancelHistory"));
    try {
      // Restore is a persistent replacement. Keep the current history intact
      // if the browser cannot store the backup.
      if (temporary.has(LS.stats)) {
        status.textContent = "Could not restore history. Check browser storage.";
        return;
      }
      const current = localStorage.getItem(LS.stats);
      let stats, changed, retired;
      try {
        const contents = file.size <= 32768 && await file.text();
        if (!pending.active()) return;
        const backup = contents && JSON.parse(contents);
        if (backup?.app === "CAD" && backup.version === 1) {
          ({ stats, changed, retired } = readHistoryFile(backup));
        }
      } catch { /* An unreadable file is also an invalid backup. */ }
      if (!pending.active()) return;
      if (!stats) {
        status.textContent = "Choose a valid CAD history backup of at most 32 KiB.";
        return;
      }
      const stillCurrent = () => {
        if (!pending.active()) return false;
        if (!$("screen-start").classList.contains("hidden") && !temporary.has(LS.stats) &&
            localStorage.getItem(LS.stats) === current) return true;
        status.textContent = "The quiz or scores changed. Choose the backup again to restore.";
        return false;
      };
      if (!stillCurrent()) return;
      const affected = [
        changed && `${changed} changed question${changed === 1 ? "" : "s"}`,
        retired && `${retired} removed question${retired === 1 ? "" : "s"}`,
      ].filter(Boolean).join(" and ");
      const warning = affected ? ` Counters will reset for ${affected}.` : "";
      if (!confirm("Replace local CAD scores with history from " + stats.attempts + " attempts?" + warning)) {
        status.textContent = "Restore cancelled.";
        return;
      }
      // A different tab can finish a quiz while the confirmation is open.
      if (!stillCurrent()) return;
      // A history file must neither import another device's local marker
      // nor bring back a completed attempt after a failed removal.
      const closed = storedAttempt(current, "closedAttempt");
      if (closed) stats.closedAttempt = closed;
      const restored = encodeStats(stats);
      localStorage.setItem(LS.stats, restored);
      recent.set(LS.stats, restored);
      refreshStartStats();
      status.textContent = "History restored. Your current quiz is unchanged." +
        (affected ? ` Reset counters for ${affected}.` : "");
    } catch {
      status.textContent = "Could not restore history. Check browser storage.";
    } finally {
      pending.finish();
    }
  };

  // Timers and unload handlers from an older tab must not revive a finished
  // quiz or erase answers that a different tab has since saved.
  let savedQuiz;
  let listedQuiz = null;
  let attemptId;
  const validAttempt = (id) => typeof id === "string" && /^\d{1,10}-\d{1,10}$/.test(id);
  function storedAttempt(raw, field) {
    if (!raw?.includes('"' + field + '"')) return;
    try {
      const id = JSON.parse(raw)?.[field];
      if (validAttempt(id)) return id;
    } catch { /* An unreadable entry cannot identify an attempt. */ }
  }
  function closedQuiz(id) {
    return validAttempt(id) && storedAttempt(readSaved(LS.stats), "closedAttempt") === id;
  }
  function followQuiz(raw, id) {
    savedQuiz = raw;
    attemptId = validAttempt(id) ? id : crypto.getRandomValues(new Uint32Array(2)).join("-");
    clearQuizNotices();
  }
  function clearQuizNotices() {
    $("sessionNotice").hidden = true;
    $("pausedConflict").hidden = true;
    $("replaceNotice").hidden = true;
  }
  // Check durable history only on an explicit retry or Finish. A tab-only
  // copy of the scores may predate another tab's completed attempt.
  function gradedInStorage(id) {
    return validAttempt(id) && storedAttempt(localStorage.getItem(LS.stats), "closedAttempt") === id;
  }
  function stopSavingQuiz() {
    savedQuiz = undefined;
    $("sessionNotice").hidden = false;
    $("pausedConflict").hidden = false;
    return false;
  }
  function canSaveQuiz() {
    if (S?.copyOnly || savedQuiz === undefined) return false;
    if (readSaved(LS.session) === savedQuiz && !closedQuiz(attemptId)) return true;
    return stopSavingQuiz();
  }
  function replaceQuiz() {
    const raw = readSaved(LS.session);
    // Older and unreadable entries may have no attempt ID. Only a known
    // finished attempt can be replaced without asking first.
    const id = storedAttempt(raw, "attemptId");
    const occupied = raw !== null && !closedQuiz(id);
    if (occupied && !confirm("Replace your saved quiz and start over?")) return false;
    // Replacing an untouched quiz can produce exactly the same order and answers.
    if (readSaved(LS.session) !== raw) {
      $("replaceNotice").hidden = false;
      refreshStartStats();
      return false;
    }
    followQuiz(raw);
    return true;
  }

  function quizSnapshot() {
    return {
      mode: S.mode, order: S.order, answers: S.answers,
      revisions: S.order.map((id) => revisions.get(id)),
      flagged: [...S.flagged], revealed: [...S.revealed], idx: S.idx,
      ...(S.fractionMs ? { fractionMs: S.fractionMs } : {}),
      elapsed: S.elapsed, shuffleMap: S.shuffleMap, showCounts: !!S.showCounts,
    };
  }

  const saveSession = () => {
    if (!S || S.finished) return;
    sampleClock();
    if (!canSaveQuiz()) return;
    const slim = { attemptId, ...quizSnapshot() };
    savedQuiz = JSON.stringify(slim);
    writeSaved(LS.session, savedQuiz);
  };
  function retireQuiz(previousStats) {
    if (!canRecordScore()) return false;
    // A replacement may have arrived while checking the other storage key.
    // Keep the new history and the saved attempt together on a conflict.
    if (readSaved(LS.stats) !== previousStats || readSaved(LS.session) !== savedQuiz) {
      return stopSavingQuiz();
    }
    writeSaved(LS.session, null);
    savedQuiz = undefined;
    return true;
  }
  function canResume(saved) {
    if (!saved || !["practice", "exam"].includes(saved.mode)) return false;
    const { order, idx = 0, elapsed = 0, answers = {}, shuffleMap = {}, flagged = [], revealed = [] } = saved;
    if (!Array.isArray(order) || !order.length || order.length > BANK.length) return false;
    if (!Number.isInteger(idx) || idx < 0 || idx >= order.length) return false;
    if (!Number.isSafeInteger(elapsed) || elapsed < 0) return false;
    if (saved.showCounts !== undefined && typeof saved.showCounts !== "boolean") return false;
    const selected = new Map();
    for (const id of order) {
      if (selected.has(String(id)) || !questionsById.has(id)) return false;
      selected.set(String(id), questionsById.get(id));
    }
    for (const ids of [flagged, revealed]) {
      if (!Array.isArray(ids) || !ids.every((id) => questionsById.has(id) && selected.has(String(id)))) return false;
    }
    for (const values of [answers, shuffleMap]) {
      if (!values || typeof values !== "object" || Array.isArray(values)) return false;
    }
    for (const [id, letters] of Object.entries(answers)) {
      const q = selected.get(id);
      if (!q || !Array.isArray(letters) || !letters.length || new Set(letters).size !== letters.length) return false;
      if (q.type === "single" && letters.length !== 1) return false;
      if (!letters.every((letter) => q.options.some((option) => option.letter === letter))) return false;
    }
    // Option shuffling applies to the whole session, and each map is a permutation.
    const mapped = Object.keys(shuffleMap).length;
    if (mapped && mapped !== order.length) return false;
    for (const [id, indices] of Object.entries(shuffleMap)) {
      const size = selected.get(id)?.options.length;
      if (!size || !Array.isArray(indices) || indices.length !== size || new Set(indices).size !== size) return false;
      if (!indices.every((index) => Number.isInteger(index) && index >= 0 && index < size)) return false;
    }
    return true;
  }

  // Work on a parsed copy only. An edit can keep the same ID and letters
  // while changing what a previously selected answer means.
  const peekSession = (raw = readSaved(LS.session)) => {
    try {
      const saved = JSON.parse(raw);
      if (!Array.isArray(saved?.order) || closedQuiz(saved.attemptId)) return null;
      if (saved.revisions === undefined && saved.order.length > BANK.length) return null;
      const updated = new Set();
      const removed = new Set();
      if (saved.revisions !== undefined) {
        const tags = saved.revisions;
        if (!Array.isArray(tags) || tags.length !== saved.order.length ||
            new Set(saved.order).size !== saved.order.length) return null;
        for (const [i, id] of saved.order.entries()) {
          if (!Number.isSafeInteger(id) || id < 1 || typeof tags[i] !== "string" || !/^\d+-\d+$/.test(tags[i])) return null;
          if (!revisions.has(id)) {
            if (!validAttempt(saved.attemptId)) return null;
            removed.add(id);
            if (saved.answers) delete saved.answers[id];
            if (saved.shuffleMap) delete saved.shuffleMap[id];
            continue;
          }
          if (tags[i] === revisions.get(id)) continue;
          updated.add(id);
          if (saved.answers) delete saved.answers[id];
          if (Array.isArray(saved.shuffleMap?.[id])) {
            const size = questionsById.get(id).options.length;
            if (saved.shuffleMap[id].length !== size) {
              saved.shuffleMap[id] = Array.from({ length: size }, (_, index) => index);
            }
          }
        }
        if (removed.size) {
          const index = saved.idx ?? 0;
          if (!Number.isInteger(index) || index < 0 || index >= saved.order.length) return null;
          // Keep the current question, or the next survivor when it was retired.
          const keep = (id) => !removed.has(id);
          const before = saved.order.slice(0, index).filter(keep).length;
          saved.revisions = tags.filter((_, i) => keep(saved.order[i]));
          saved.order = saved.order.filter(keep);
          if (!saved.order.length) return null;
          saved.idx = Math.min(before, saved.order.length - 1);
          if (Array.isArray(saved.flagged)) saved.flagged = saved.flagged.filter(keep);
          if (Array.isArray(saved.revealed)) saved.revealed = saved.revealed.filter(keep);
        }
        if (updated.size) {
          if (Array.isArray(saved.revealed)) saved.revealed = saved.revealed.filter((id) => !updated.has(id));
          saved.idx = saved.order.findIndex((id) => updated.has(id));
        }
      }
      return canResume(saved) ? { ...saved, updated: updated.size, removed: removed.size } : null;
    } catch { return null; }
  };

  // A paused attempt is portable even when this tab cannot save it.
  // Scores and the per-tab attempt identifier are deliberately separate.
  const quizFileLimit = 256 * 1024;
  $("quizExport").onclick = () => {
    if (!S || S.finished || !$("screen-quiz").classList.contains("hidden") ||
        $("screen-paused").classList.contains("hidden")) return;
    const quiz = quizSnapshot();
    downloadQuiz(quiz, $("quizDownload"), $("quizExportStatus"));
  };

  function downloadQuiz(quiz, link, status) {
    const json = JSON.stringify({ app: "CAD", version: 1, quiz });
    if (json.length > quizFileLimit || !readQuizFile(JSON.parse(json))) {
      status.textContent = "This attempt cannot be saved as a quiz file.";
      return;
    }
    link.href = "data:application/json;charset=utf-8," + encodeURIComponent(json);
    link.click();
    link.removeAttribute("href");
    status.textContent = link === $("quizDownload")
      ? "Quiz download requested. Keep the file private."
      : "Practice download requested. Use Restore a paused quiz on the home screen to open it.";
  }

  function readQuizFile(file) {
    if (file?.app !== "CAD" || file.version !== 1 || !file.quiz) return null;
    const { mode, order, answers, revisions: tags, flagged, revealed, idx,
      elapsed, fractionMs = 0, shuffleMap, showCounts } = file.quiz;
    if (!Array.isArray(order) || !order.length || order.length > BANK.length ||
        !Array.isArray(tags) || tags.length !== order.length ||
        !order.every((id, i) => revisions.has(id) && tags[i] === revisions.get(id))) return null;
    if (!Number.isInteger(idx) || idx < 0 || idx >= order.length ||
        !Number.isSafeInteger(elapsed) || elapsed < 0 ||
        !Number.isInteger(fractionMs) || fractionMs < 0 || fractionMs > 999) return null;
    const inQuiz = new Set(order);
    if (inQuiz.size !== order.length) return null;
    for (const ids of [flagged, revealed]) {
      if (!Array.isArray(ids) || ids.length > order.length || new Set(ids).size !== ids.length ||
          !ids.every((id) => inQuiz.has(id))) return null;
    }
    for (const map of [answers, shuffleMap]) {
      if (!map || Array.isArray(map) || typeof map !== "object") return null;
    }
    const quiz = { mode, order, answers, revisions: tags, flagged, revealed,
      idx, elapsed, fractionMs, shuffleMap, showCounts };
    if (!canResume(quiz) || typeof quiz.showCounts !== "boolean") return null;
    if (revealed.some((id) => mode !== "practice" || !answers[id])) return null;
    if (Object.values(answers).some((letters) => new Set(letters).size !== letters.length)) return null;
    return quiz;
  }

  $("quizFile").onchange = async () => {
    const input = $("quizFile");
    const file = input.files[0];
    if (!file || input.disabled) return;
    const status = $("quizImportStatus");
    const option = $("quizCopy");
    const copyOnly = !!option.checked;
    const pending = beginImport(input, status, $("cancelQuiz"), option);
    try {
      if (!BANK.length || S || (!copyOnly && temporary.has(LS.session))) {
        status.textContent = "Load the questions and restore browser storage first.";
        return;
      }
      const original = copyOnly ? null : localStorage.getItem(LS.session);
      let quiz;
      try {
        const contents = file.size <= quizFileLimit && await file.text();
        if (pending.active() && contents) quiz = readQuizFile(JSON.parse(contents));
      } catch { /* Treat unreadable files as invalid. */ }
      if (!pending.active()) return;
      if (!quiz) {
        status.textContent = "Choose a valid CAD quiz file of at most 256 KiB for this question bank.";
        return;
      }
      if (copyOnly) {
        if (S || $("screen-start").classList.contains("hidden")) {
          status.textContent = "The quiz changed. Choose the file again to open a copy.";
          return;
        }
        status.textContent = "Opened a copy. Your saved quiz and scores are unchanged.";
        pending.finish();
        startSession(quiz, true);
        return;
      }
      const current = () => {
        if (!pending.active()) return false;
        if (!S && !$("screen-start").classList.contains("hidden") && !temporary.has(LS.session) &&
            localStorage.getItem(LS.session) === original) return true;
        status.textContent = "The saved quiz changed. Choose the file again to restore.";
        return false;
      };
      if (!current()) return;
      const count = quiz.order.length === 1 ? "1 question" : quiz.order.length + " questions";
      if (!confirm("Replace the saved CAD quiz with this " + quiz.mode +
          " attempt (" + count + ")? Your scores will stay unchanged.")) {
        status.textContent = "Quiz restore cancelled.";
        return;
      }
      if (!current()) return;
      const attemptId = crypto.getRandomValues(new Uint32Array(2)).join("-");
      const raw = JSON.stringify({ attemptId, ...quiz });
      localStorage.setItem(LS.session, raw);
      recent.set(LS.session, raw);
      refreshStartStats();
      status.textContent = "Quiz restored. Resume when you are ready.";
      $("resumeBtn").focus();
    } catch {
      status.textContent = copyOnly ? "Could not open a copy of the quiz."
        : "Could not restore the quiz. Check browser storage.";
    } finally {
      pending.finish();
    }
  };

  // ---------- theme ----------
  function applyTheme(t, save = true) {
    document.documentElement.setAttribute("data-theme", t);
    $("themeBtn").firstChild.textContent = t === "dark" ? "🌙 " : "☀️ ";
    if (save) writeSaved(LS.theme, t);
  }
  $("themeBtn").addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "dark" ? "light" : "dark");
  });

  // ---------- start screen wiring ----------
  const settings = { mode: "practice", count: "all" };

  function wireSeg(segId, key, cb) {
    $(segId).addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      [...$(segId).children].forEach((c) => c.setAttribute("aria-pressed", "false"));
      b.setAttribute("aria-pressed", "true");
      settings[key] = b.dataset[key];
      if (cb) cb();
    });
  }
  wireSeg("modeSeg", "mode");
  wireSeg("countSeg", "count");

  // A correct answer retires a question. Skips do not change its practice history.
  function recordedMisses(st) {
    const counts = {};
    if (!st.missed || typeof st.missed !== "object" || Array.isArray(st.missed)) return counts;
    for (const { id } of BANK) {
      if (st.questionVersions !== undefined && st.questionVersions?.[id] !== revisions.get(id)) continue;
      const n = st.missed[id];
      if (n === 1 || n === 2) counts[id] = n;
    }
    return counts;
  }

  // Keep the choices stable when the other filters change. A selected
  // topic with no matches should not fall back to the entire bank.
  const bankTopics = new Map();
  function loadStudyTopics() {
    bankTopics.clear();
    for (const q of BANK) bankTopics.set(q.id, topicOf(q));
    const select = $("studyTopic");
    const previous = select.value;
    select.innerHTML = "";
    const names = [...new Set(bankTopics.values())].sort((a, b) => a.localeCompare(b));
    for (const topic of ["", ...names]) {
      const option = el("option");
      option.value = topic;
      option.textContent = topic || "All topics";
      select.appendChild(option);
    }
    select.value = names.includes(previous) ? previous : "";
  }

  function availableQuestions(misses = recordedMisses(loadStats())) {
    const types = [];
    if ($("incSingle").checked) types.push("single");
    if ($("incMulti").checked) types.push("multi");
    const topic = $("studyTopic").value;
    let pool = BANK.filter((q) => types.includes(q.type) && (!topic || bankTopics.get(q.id) === topic));
    if ($("missedOnly").checked) pool = pool.filter((q) => misses[q.id] === 2);
    return $("dedupe").checked ? dedupeQuestions(pool) : pool;
  }

  function refreshStartStats() {
    // Hiding a focused action can move focus to the document immediately.
    const active = document.activeElement;
    const st = loadStats();
    const misses = recordedMisses(st);
    const repeated = Object.values(misses).filter((n) => n === 2).length;
    $("missedCount").textContent = repeated;
    if (!repeated) $("missedOnly").checked = false;
    $("missedOnly").disabled = !repeated;
    if (!repeated && active === $("missedOnly") && !$("screen-start").classList.contains("hidden")) {
      $("dedupe").focus();
    }
    const avail = availableQuestions(misses).length;
    $("statTotal").textContent = avail;
    $("qCount").textContent = avail;
    $("countAll").textContent = `All (${avail})`;
    $("topicPool").textContent = avail === 1 ? "1 matching question" : `${avail} matching questions`;
    $("statBest").textContent = st.best != null ? st.best + "%" : "–";
    $("statWorst").textContent = st.worst != null ? st.worst + "%" : "–";
    $("statAttempts").textContent = st.attempts || 0;
    renderHistory(st.history, st.histAt, st.attempts, st.tallies);
    showRecentTopics(st.topicHistory);
    listedQuiz = readSaved(LS.session);
    const sess = peekSession(listedQuiz);
    const details = $("resumeDetails");
    details.hidden = !sess;
    details.textContent = sess
      ? [sess.mode === "exam" ? "Exam" : "Practice",
        "Question " + ((sess.idx ?? 0) + 1) + " of " + sess.order.length,
        "Time " + fmtTime(sess.elapsed ?? 0)].join(" · ")
      : "";
    const discard = $("discardQuizBtn");
    discard.hidden = listedQuiz === null || temporary.has(LS.session);
    discard.textContent = sess ? "Discard saved quiz" : "Remove unusable saved quiz";
    if (sess) {
      const { answered, mismatch } = progress(sess);
      $("statResume").textContent = `${answered}/${sess.order.length}` + (mismatch ? ` · ${mismatch} to check` : "");
      if (sess.updated) $("statResume").textContent += " · " + sess.updated + " updated";
      if (sess.removed) $("statResume").textContent += " · " + sess.removed + " removed";
      $("resumeRow").classList.remove("hidden");
    } else {
      $("statResume").textContent = "–";
      $("resumeRow").classList.add("hidden");
    }
    const lostResume = !sess && (active === $("resumeBtn") || active === $("resumeCopyBtn"));
    if ((lostResume || (active === discard && discard.hidden)) &&
        !$("screen-start").classList.contains("hidden")) {
      $(sess ? "resumeBtn" : "startBtn").focus();
    }
  }

  // Line chart of the score of every attempt over time. A dot per attempt (colored
  // by the same bands as the results verdict), a connecting line, a dashed 70% pass
  // reference and a linear-regression trend line so the evolution of the success
  // rate is visible at a glance. `times` (optional) holds the finish timestamp of
  // each attempt so the x-axis can show real dates instead of attempt numbers.
  function renderHistory(history, times, attempts, tallies) {
    const box = $("statHistory");
    if (!history || !history.length) { box.innerHTML = ""; box.classList.add("hidden"); return; }
    const data = history.slice(-30);
    const n = data.length;
    const first = attempts - n;
    const open = $("scoreRows")?.open;
    const t = (times || []).slice(-n);
    const dates = data.map((_, i) => {
      const ms = t[i - n + t.length];
      return validTime(ms) ? new Date(ms).toLocaleDateString() : null;
    });

    const W = 340, H = 120, padL = 28, padR = 10, padT = 10, padB = 18;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const X = (i) => padL + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const Y = (p) => padT + (1 - Math.max(0, Math.min(100, p)) / 100) * plotH;
    const band = (p) => (p >= PASS_MARK ? "ok" : p >= REVIEW_MARK ? "mid" : "low");
    const dateOf = (i) => dates[i] ?? `#${first + i + 1}`;
    const rows = data.map((pct, i) => {
      const id = first + i + 1;
      const counts = tallies?.[id];
      const breakdown = counts
        ? `${counts[0]} correct, ${counts[1]} wrong, ${counts[2]} skipped`
        : "Not recorded";
      const outcome = counts && counts[0] + counts[1] === 0
        ? "None graded" : pct >= PASS_MARK ? "Met" : "Below";
      return `<tr><th scope="row">${id}</th><td>${dates[i] ?? "Not recorded"}</td>` +
        `<td>${pct}%</td><td>${outcome}</td>` +
        (tallies ? `<td>${breakdown}</td>` : "") + "</tr>";
    }).join("");

    // horizontal gridlines + y labels at 0 / 50 / 100
    const grid = [0, 50, 100]
      .map((v) =>
        `<line class="chart-grid" x1="${padL}" y1="${Y(v).toFixed(1)}" x2="${W - padR}" y2="${Y(v).toFixed(1)}" />` +
        `<text class="chart-lbl" x="${padL - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end">${v}</text>`)
      .join("");

    // 70% pass reference line
    const passLine = `<line class="chart-pass" x1="${padL}" y1="${Y(PASS_MARK).toFixed(1)}" x2="${W - padR}" y2="${Y(PASS_MARK).toFixed(1)}" />`;

    // score polyline + a dot per attempt
    const pts = data.map((p, i) => `${X(i).toFixed(1)},${Y(p).toFixed(1)}`).join(" ");
    const line = n > 1 ? `<polyline class="chart-line" points="${pts}" />` : "";
    const dots = data
      .map((p, i) => {
        const last = i === n - 1;
        return `<circle class="dot-${band(p)}${last ? " dot-last" : ""}" cx="${X(i).toFixed(1)}" cy="${Y(p).toFixed(1)}" r="${last ? 3.4 : 2.5}">` +
          `<title>Attempt ${first + i + 1} · ${dateOf(i)}: ${p}%</title></circle>`;
      })
      .join("");

    // linear-regression trend line (needs at least 2 points)
    let trend = "", dir = "";
    if (n > 1) {
      let sx = 0, sy = 0, sxy = 0, sxx = 0;
      data.forEach((p, i) => { sx += i; sy += p; sxy += i * p; sxx += i * i; });
      const denom = n * sxx - sx * sx;
      if (denom !== 0) {
        const m = (n * sxy - sx * sy) / denom;
        const b = (sy - m * sx) / n;
        trend = `<line class="chart-trend" x1="${X(0).toFixed(1)}" y1="${Y(b).toFixed(1)}" x2="${X(n - 1).toFixed(1)}" y2="${Y(b + m * (n - 1)).toFixed(1)}" />`;
        dir = m > 0.5 ? "▲ improving" : m < -0.5 ? "▼ declining" : "▬ steady";
      }
    }

    const avg = displayPercent(data.reduce((a, p) => a + p, 0) / n);
    const xlabels =
      `<text class="chart-lbl" x="${padL}" y="${H - 5}" text-anchor="start">${dateOf(0)}</text>` +
      (n > 1 ? `<text class="chart-lbl" x="${W - padR}" y="${H - 5}" text-anchor="end">${dateOf(n - 1)}</text>` : "");

    box.innerHTML =
      `<div class="history-head"><span>Score over time</span><span>avg ${avg}%${dir ? " · " + dir : ""}</span></div>` +
      `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Score per attempt over time">` +
      grid + passLine + trend + line + dots + xlabels +
      `</svg>` +
      `<details id="scoreRows"${open ? " open" : ""}><summary>View scores as a table</summary>` +
      `<table><caption>Recent scores, oldest first</caption>` +
      `<thead><tr><th scope="col">Attempt</th><th scope="col">Date</th>` +
      `<th scope="col">Score</th><th scope="col">${PASS_MARK}% target</th>` +
      (tallies ? '<th scope="col">Answers</th>' : "") + "</tr></thead>" +
      `<tbody>${rows}</tbody></table></details>`;
    box.classList.remove("hidden");
  }

  // ---------- build session ----------
  function buildOrder() {
    let pool = availableQuestions();
    if (!pool.length) {
      const message = $("missedOnly").checked
        ? "No repeated misses match these filters"
        : "Select at least one question type";
      toast($("studyTopic").value ? "No questions match this topic and these filters" : message);
      return null;
    }

    if ($("shuffleQ").checked) pool = shuffle(pool);
    if (settings.count !== "all") {
      const n = parseInt(settings.count, 10);
      pool = pool.slice(0, n);
    }
    const order = pool.map((q) => q.id);

    // per-question option shuffle map
    const shuffleMap = {};
    if ($("shuffleO").checked) {
      pool.forEach((q) => {
        if (q.options.length) shuffleMap[q.id] = shuffle(q.options.map((_, i) => i));
      });
    }
    return { order, shuffleMap };
  }

  function startSession(restore, copyOnly = false) {
    if (restore) {
      S = {
        mode: restore.mode, order: restore.order, answers: restore.answers || {},
        flagged: new Set(restore.flagged || []), idx: restore.idx || 0,
        elapsed: restore.elapsed || 0, fractionMs: savedFraction(restore), shuffleMap: restore.shuffleMap || {},
        finished: false, showCounts: !!restore.showCounts,
        // A missing choice cannot have been checked. Keep it editable on local recovery.
        revealed: new Set(restore.mode === "practice"
          ? (restore.revealed || Object.keys(restore.answers || {}).map(Number)).filter((id) => restore.answers?.[id])
          : []),
      };
    } else {
      const built = buildOrder();
      if (!built || !replaceQuiz()) return;
      S = {
        mode: settings.mode, order: built.order, answers: {},
        flagged: new Set(), idx: 0, elapsed: 0, shuffleMap: built.shuffleMap,
        finished: false, revealed: new Set(), showCounts: $("showCounts").checked,
      };
    }
    if (copyOnly) {
      // Enter this mode only on a local choice, never on a field from a file.
      savedQuiz = attemptId = undefined;
      clearQuizNotices();
      S.copyOnly = true;
      S.openPending = true;
      showPaused(true);
      return;
    }
    show("quiz");
    startTimer();
    renderQuestion();
    saveSession();
  }

  // ---------- timer ----------
  // Timers can be delayed by a busy or background tab. Measure elapsed
  // time separately from how often the browser delivers callbacks.
  let clock = null;
  function sampleClock() {
    if (!S || !clock || S.finished) return;
    const now = Math.floor(performance.now());
    if (!Number.isSafeInteger(now) || now < clock.last) return;
    const ms = (S.fractionMs || 0) + (now - clock.last);
    clock.last = now;
    S.fractionMs = ms % 1000;
    S.elapsed = Math.min(Number.MAX_SAFE_INTEGER, S.elapsed + Math.floor(ms / 1000));
    $("timer").textContent = fmtTime(S.elapsed);
  }

  function savedFraction(saved) {
    const ms = saved.fractionMs;
    return Number.isInteger(ms) && ms > 0 && ms < 1000 ? ms : 0;
  }

  function startTimer() {
    stopTimer();
    const active = { last: Math.floor(performance.now()), saved: S.elapsed };
    clock = active;
    $("timer").textContent = fmtTime(S.elapsed);
    timerInt = setInterval(() => {
      if (!S || S.finished || active !== clock) return;
      sampleClock();
      if (S.elapsed - active.saved >= 5) {
        active.saved = S.elapsed;
        saveSession();
      }
    }, 1000);
  }

  function stopTimer() {
    if (timerInt !== null) clearInterval(timerInt);
    timerInt = null;
    clock = null;
  }

  // ---------- question access ----------
  let questionsById = new Map();
  const qById = (id) => questionsById.get(id);
  const curQ = () => qById(S.order[S.idx]);

  function orderedOptions(q) {
    const map = S.shuffleMap[q.id];
    if (!map) return q.options;
    return map.map((i) => q.options[i]);
  }

  // ---------- render question ----------
  function renderBadges(q) {
    const badges = $("qBadges");
    badges.innerHTML = "";
    badges.appendChild(el("span", "badge", `#${q.id}`));
    const typeLabel = { single: "Single choice", multi: "Multiple answers" }[q.type];
    badges.appendChild(el("span", `badge ${q.type}`, typeLabel));
    if (S.flagged.has(q.id)) badges.appendChild(el("span", "badge flag", "⚑ Flagged"));
    $("flagBtn").setAttribute("aria-pressed", S.flagged.has(q.id) ? "true" : "false");
  }

  function renderQuestion() {
    const q = curQ();
    const total = S.order.length;

    $("progLabel").textContent = `Question ${S.idx + 1} of ${total}`;
    updateAnsweredLabel();
    $("progBar").style.width = `${((S.idx + 1) / total) * 100}%`;

    renderBadges(q);

    $("qText").innerHTML = escapeHtml(displayText(q));
    renderImage(q);

    renderOptions(q);
    renderFeedback(q);

    // nav button labels
    $("prevBtn").disabled = S.idx === 0;
    $("nextBtn").textContent = S.idx === total - 1 ? "Finish ✓" : "Next →";

    if (!$("gridPanel").classList.contains("hidden")) renderGrid();
    $("qText").focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Optional illustration attached to a question (ServiceNow UI screenshot).
  function renderImage(q, fig = $("qImage")) {
    if (!q.image) { fig.innerHTML = ""; fig.classList.add("hidden"); return; }
    const src = q.image.split("/").map(encodeURIComponent).join("/");
    fig.innerHTML = `<img src="${src}" alt="Illustration for question #${q.id}" loading="lazy" />`;
    fig.classList.remove("hidden");
  }

  function renderOptions(q) {
    const box = $("qOptions");
    box.innerHTML = "";
    const action = $("clearAnswerBtn");
    const undo = $("undoChoiceBtn");
    const redo = $("redoChoiceBtn");
    $("clearAnswerStatus").textContent = "";

    const sel = S.answers[q.id] || [];
    const reveal = S.mode === "practice" && S.revealed.has(q.id);
    const edits = S.choiceEdits?.get(q.id);
    // Hiding a focused button even briefly can move focus to the page.
    undo.hidden = reveal || !edits?.undo.length;
    redo.hidden = reveal || !edits?.redo.length;
    if (!reveal && edits) {
      if ($("letterMode").value === "typed") {
        undo.setAttribute("aria-keyshortcuts", "Control+Z Meta+Z");
        redo.setAttribute("aria-keyshortcuts", "Control+Shift+Z Meta+Shift+Z Control+Y Meta+Y");
      } else {
        undo.removeAttribute("aria-keyshortcuts");
        redo.removeAttribute("aria-keyshortcuts");
      }
    }
    const canRestore = S.cleared?.has(q.id);
    action.hidden = reveal || (!sel.length && !canRestore);
    action.textContent = canRestore ? "Restore answer" : "Clear answer";

    orderedOptions(q).forEach((o) => {
      const btn = el("button", "opt");
      btn.dataset.letter = o.letter;
      const isSel = sel.includes(o.letter);
      btn.setAttribute("aria-pressed", String(isSel));
      const isCorrect = q.correct.includes(o.letter);

      if (reveal) {
        btn.disabled = true;
        if (isCorrect) btn.classList.add("correct");
        else if (isSel) btn.classList.add("wrong");
        if (isSel || isCorrect) btn.classList.add("revealed");
      } else if (isSel) {
        btn.classList.add("selected");
      }

      const mark = reveal
        ? (isCorrect ? '<span class="mark">✓</span>' : (isSel ? '<span class="mark">✗</span>' : ""))
        : "";

      btn.innerHTML =
        `<span class="letter">${o.letter}</span><span class="otext">${escapeHtml(o.text)}</span>${mark}`;
      btn.onclick = () => { if (box.contains(btn)) selectOption(q, o.letter); };
      box.appendChild(btn);
    });
  }

  function reflectChoice(q, message) {
    renderOptions(q);
    renderFeedback(q);
    updateAnsweredLabel();
    if (!$("gridPanel").classList.contains("hidden")) renderGrid();
    saveSession();
    $("clearAnswerStatus").textContent = message;
  }

  // Option edits stay in this tab. The saved quiz contains only the answer.
  function replaySelection(undoing) {
    if (!S || S.finished || !clock) return;
    const q = curQ();
    const edits = S.choiceEdits?.get(q.id);
    if (!edits || S.revealed.has(q.id)) return;
    const from = undoing ? edits.undo : edits.redo;
    const to = undoing ? edits.redo : edits.undo;
    const next = from.pop();
    if (!next) return;
    const focus = document.activeElement;
    const letter = $("qOptions").contains(focus) && focus?.dataset.letter;
    to.push(S.answers[q.id] || []);
    if (next.length) S.answers[q.id] = next;
    else delete S.answers[q.id];
    reflectChoice(q, undoing ? "Selection undone." : "Selection redone.");
    if (letter) {
      const button = [...$("qOptions").children].find((item) => item.dataset.letter === letter);
      button?.focus({ preventScroll: true });
    } else if ((focus === $("undoChoiceBtn") || focus === $("redoChoiceBtn")) && focus.hidden) {
      $(undoing ? "redoChoiceBtn" : "undoChoiceBtn").focus({ preventScroll: true });
    }
  }
  $("undoChoiceBtn").onclick = () => replaySelection(true);
  $("redoChoiceBtn").onclick = () => replaySelection(false);

  // One reversible clear per question, kept only while this attempt is open.
  // A checked practice answer is final. A new selection replaces a pending restore.
  $("clearAnswerBtn").onclick = () => {
    if (!S || S.finished || !clock) return;
    const q = curQ();
    if ((S.mode === "practice" && S.revealed.has(q.id))) return;
    const cleared = S.cleared ??= new Map();
    const previous = cleared.get(q.id);
    if (previous) {
      S.answers[q.id] = previous;
      cleared.delete(q.id);
    } else {
      if (!S.answers[q.id]?.length) return;
      cleared.set(q.id, S.answers[q.id].slice());
      delete S.answers[q.id];
    }
    S.choiceEdits?.delete(q.id);
    reflectChoice(q, previous ? "Answer restored." : "Question left unanswered.");
  };

  function selectOption(q, letter) {
    if (!S || S.finished || !clock || q !== curQ() || S.revealed.has(q.id)) return;
    const previous = S.answers[q.id] || [];
    if (q.type === "multi" || (S.mode === "exam" && previous[0] !== letter)) {
      S.choiceEdits ??= new Map();
      const edits = S.choiceEdits.get(q.id) || { undo: [], redo: [] };
      edits.undo.push(previous);
      if (edits.undo.length > 32) edits.undo.shift();
      edits.redo.length = 0;
      S.choiceEdits.set(q.id, edits);
    }
    S.cleared?.delete(q.id);
    const focusOption = $("qOptions").contains(document.activeElement);
    let sel = S.answers[q.id] ? S.answers[q.id].slice() : [];

    if (q.type === "multi") {
      if (sel.includes(letter)) sel = sel.filter((l) => l !== letter);
      else sel.push(letter);
      if (sel.length) S.answers[q.id] = sel;
      else delete S.answers[q.id]; // empty selection = unanswered
      renderOptions(q);
      renderFeedback(q); // refresh the "Check answer" affordance
    } else {
      sel = [letter];
      S.answers[q.id] = sel;
      if (S.mode === "practice") {
        S.revealed.add(q.id);
        renderOptions(q);
        renderFeedback(q);
      } else {
        renderOptions(q);
      }
    }
    if (focusOption) {
      // Selecting recreates the buttons, including the focused one.
      const option = [...$("qOptions").children].find((button) => button.dataset.letter === letter);
      if (option && !option.disabled) option.focus({ preventScroll: true });
      else $("feedback").focus();
    }
    updateAnsweredLabel();
    if (!$("gridPanel").classList.contains("hidden")) renderGrid();
    saveSession();
  }

  // Count hints are opt-in. The overview, resume screen and confirmation
  // must not reveal the answer length when the question hides it.
  function answerState(session, id) {
    const selected = session.answers?.[id]?.length || 0;
    if (!selected) return "unanswered";
    if (!session.showCounts) return "answered";
    const q = qById(id);
    if (q.type !== "multi" || selected === q.correct.length) return "answered";
    if (session.mode === "practice") {
      const shown = session.revealed;
      if (!shown || shown.has(id)) return "answered";
    }
    return "mismatch";
  }

  function progress(session) {
    const counts = { answered: 0, unanswered: 0, mismatch: 0 };
    // Saved sessions carry arrays. Index them once for the whole overview.
    const quiz = Array.isArray(session.revealed)
      ? { ...session, revealed: new Set(session.revealed) } : session;
    for (const id of quiz.order) counts[answerState(quiz, id)]++;
    return counts;
  }

  function updateAnsweredLabel() {
    const { answered, mismatch } = progress(S);
    $("answeredLabel").textContent = `${answered} answered` + (mismatch ? ` · ${mismatch} to check` : "");
    const q = curQ();
    const hint = $("choiceCount");
    const visible = S.showCounts && q.type === "multi" && !(S.mode === "practice" && S.revealed.has(q.id));
    hint.hidden = !visible;
    hint.textContent = visible ? `${S.answers[q.id]?.length || 0} selected · choose ${q.correct.length}` : "";
  }

  function renderFeedback(q) {
    const fb = $("feedback");
    if (S.mode !== "practice" || !S.revealed.has(q.id)) {
      fb.classList.add("hidden");
      fb.innerHTML = "";
      // In practice + multi, offer a "check" button
      if (S.mode === "practice" && q.type === "multi" && !S.revealed.has(q.id) && (S.answers[q.id] || []).length) {
        fb.classList.remove("hidden");
        fb.className = "feedback";
        const need = q.correct.length;
        const label = S.showCounts ? `Check answer (${need} expected)` : "Check answer";
        const btn = el("button", "btn-primary", label);
        btn.style.width = "auto";
        btn.onclick = () => {
          if (!S || S.finished || !clock || q !== curQ() || !fb.contains(btn) || !S.answers[q.id]?.length) return;
          S.choiceEdits?.delete(q.id);
          S.revealed.add(q.id);
          renderOptions(q);
          renderFeedback(q);
          updateAnsweredLabel();
          if (!$("gridPanel").classList.contains("hidden")) renderGrid();
          $("feedback").focus();
          saveSession();
        };
        fb.appendChild(btn);
      }
      return;
    }
    const sel = S.answers[q.id] || [];
    const ok = sameSet(sel, q.correct);
    fb.classList.remove("hidden");
    fb.className = "feedback " + (ok ? "ok" : "no");
    const correctText = q.correct.join(", ");
    fb.innerHTML = ok
      ? `<b>✓ Correct!</b> Answer: <b>${correctText}</b>`
      : `<b>✗ Incorrect.</b> Correct answer: <b>${correctText}</b>` +
        (sel.length ? ` · You chose: ${sel.join(", ")}` : " · (no selection)");
  }

  // ---------- navigation ----------
  function go(delta) {
    const n = S.idx + delta;
    if (n < 0 || n >= S.order.length) return;
    S.idx = n;
    renderQuestion();
    saveSession();
  }
  $("prevBtn").onclick = () => go(-1);
  $("nextBtn").onclick = () => {
    if (S.idx === S.order.length - 1) finish();
    else go(1);
  };
  function toggleFlag(id) {
    if (S.flagged.has(id)) S.flagged.delete(id);
    else S.flagged.add(id);
    renderBadges(curQ());
    if (!$("gridPanel").classList.contains("hidden")) renderGrid();
    saveSession();
  }
  $("flagBtn").onclick = () => toggleFlag(curQ().id);
  const gridViews = {
    all: $("gridAllBtn"),
    unfinished: $("gridOpenBtn"),
    mismatch: $("gridCountBtn"),
    flagged: $("gridFlaggedBtn"),
  };
  let gridView = "all";
  for (const [view, button] of Object.entries(gridViews)) {
    button.onclick = () => {
      gridView = view;
      renderGrid();
    };
  }
  const numberField = $("gridNumber");
  function resetGridError() {
    numberField.setAttribute("aria-invalid", "false");
    $("gridError").textContent = "";
  }
  numberField.oninput = resetGridError;
  numberField.onkeydown = (event) => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Enter" && event.repeat) event.preventDefault();
    if (event.key !== "Escape" || $("gridPanel").classList.contains("hidden")) return;
    event.preventDefault();
    closeGrid();
    $("gridToggle").focus();
  };
  $("gridJump").onsubmit = (event) => {
    event.preventDefault();
    if (!S || S.finished || $("screen-quiz").classList.contains("hidden") ||
        $("gridPanel").classList.contains("hidden")) return;
    // Numbers refer to this run's order, even while a filter hides some cells.
    const raw = numberField.value.trim();
    const number = Number(raw);
    if (!/^\d+$/.test(raw) || number < 1 || number > S.order.length) {
      numberField.setAttribute("aria-invalid", "true");
      $("gridError").textContent = "Enter a question number from 1 to " + S.order.length + ".";
      numberField.focus();
      return;
    }
    closeGrid();
    go(number - 1 - S.idx);
  };
  function closeGrid() {
    numberField.value = "";
    resetGridError();
    $("gridPanel").classList.add("hidden");
    $("gridToggle").setAttribute("aria-expanded", "false");
    gridView = "all";
  }
  $("gridToggle").onclick = () => {
    const panel = $("gridPanel");
    if (!panel.classList.contains("hidden")) return closeGrid();
    panel.classList.remove("hidden");
    $("gridToggle").setAttribute("aria-expanded", "true");
    $("gridRange").textContent = "(1–" + S.order.length + ")";
    renderGrid();
    panel.scrollIntoView({ behavior: "smooth" });
  };
  $("finishBtn").onclick = () => finish();

  function needsAttention(id) {
    if (gridView === "flagged") return S.flagged.has(id);
    const state = answerState(S, id);
    return gridView === "mismatch" ? state === "mismatch" : state !== "answered";
  }

  $("nextOpenBtn").onclick = () => {
    for (let step = 1; step <= S.order.length; step++) {
      const index = (S.idx + step) % S.order.length;
      if (needsAttention(S.order[index])) {
        go(index - S.idx);
        return;
      }
    }
  };

  // Only the visible buttons participate. Arrow navigation must not grade
  // a quiz when the active question happens to be the last one.
  function moveGridFocus(event, grid) {
    const cells = [...grid.children];
    const index = cells.indexOf(event.target);
    if (index < 0) return;
    let next = index;
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = cells.length - 1; break;
      case "ArrowLeft": next--; break;
      case "ArrowRight": next++; break;
      case "ArrowUp":
      case "ArrowDown": {
        // CSS lays out a different number of columns after a resize or zoom.
        const width = cells.findIndex((cell) => cell.offsetTop !== cells[0].offsetTop);
        if (width > 0) {
          if (event.key === "ArrowUp") next -= width;
          else if ((Math.floor(index / width) + 1) * width < cells.length) {
            next = Math.min(index + width, cells.length - 1);
          }
        }
        break;
      }
      default: return;
    }
    event.preventDefault();
    if (cells[next] && index !== next) {
      const previous = cells.find((cell) => cell.tabIndex === 0);
      if (previous) previous.tabIndex = -1;
      cells[next].tabIndex = 0;
      cells[next].focus();
    }
  }

  function renderGrid() {
    const g = $("grid");
    const focusIndex = [...g.children].indexOf(document.activeElement);
    const focused = g.children[focusIndex]?.dataset.question;
    let restore;
    g.innerHTML = "";
    gridViews.mismatch.classList.toggle("hidden", !S.showCounts);
    if (!S.showCounts && gridView === "mismatch") gridView = "all";
    for (const [view, button] of Object.entries(gridViews)) {
      button.setAttribute("aria-pressed", String(gridView === view));
    }
    $("nextOpenBtn").textContent = gridView === "flagged" ? "Next flagged question"
      : gridView === "mismatch" ? "Next count to check" : "Next unfinished";
    $("nextOpenBtn").disabled = !S.order.some(needsAttention);
    $("countLegend").classList.toggle("hidden", !S.showCounts);
    S.order.forEach((id, i) => {
      if (gridView === "flagged" && !S.flagged.has(id)) return;
      const state = answerState(S, id);
      if (gridView === "unfinished" && state === "answered") return;
      if (gridView === "mismatch" && state !== "mismatch") return;
      const c = el("button", "gcell", String(i + 1));
      c.dataset.question = String(id);
      c.tabIndex = -1;
      if (focused === c.dataset.question) restore = c;
      c.classList.add(state === "mismatch" ? "count-mismatch" : state);
      if (S.flagged.has(id)) c.classList.add("flagged");
      const label = state === "mismatch" ? "check selection count" : state;
      c.setAttribute("aria-label", `Question ${i + 1}, ${label}${S.flagged.has(id) ? ", flagged" : ""}`);
      if (i === S.idx) {
        c.classList.add("current");
        c.setAttribute("aria-current", "step");
      }
      c.onclick = () => go(i - S.idx);
      g.appendChild(c);
    });
    const count = g.children.length;
    const matches = count ? `Showing ${count} of ${S.order.length}` : "No matching questions";
    if ($("gridMatches").textContent !== matches) $("gridMatches").textContent = matches;
    // A shortcut may remove the focused cell from the filtered list.
    const current = [...g.children].find((cell) => cell.dataset.question === String(S.order[S.idx]));
    const nearby = focusIndex < 0 ? null : g.children[Math.min(focusIndex, count - 1)];
    const stop = restore || nearby || current || g.children[0];
    if (stop) stop.tabIndex = 0;
    if (focusIndex >= 0) (stop || gridViews[gridView]).focus({ preventScroll: true });
  }

  // ---------- finish & score ----------
  function gradeOne(q) {
    const sel = S.answers[q.id];
    if (!sel || !sel.length) return "skip";
    return sameSet(sel, q.correct) ? "correct" : "wrong";
  }

  function finish() {
    if (!S || S.finished) return;
    if (S.mode === "exam") {
      const { unanswered, mismatch } = progress(S);
      const open = [];
      if (unanswered) open.push(`${unanswered} unanswered`);
      if (mismatch) open.push(`${mismatch} with the wrong number of selections`);
      if (open.length && !confirm(`${open.join(" and ")}. Finish anyway?`)) return;
    }
    sampleClock();
    S.finished = true;
    stopTimer();

    const previousStats = S.copyOnly ? null : readSaved(LS.stats);
    const st = loadStats(previousStats);
    st.missed = recordedMisses(st);
    let correct = 0, wrong = 0, skip = 0;
    S.order.forEach((id) => {
      const r = gradeOne(qById(id));
      if (r === "correct") {
        correct++;
        delete st.missed[id];
      } else if (r === "wrong") {
        wrong++;
        st.missed[id] = Math.min(2, (st.missed[id] || 0) + 1);
      } else skip++;
    });
    const graded = correct + wrong;
    const passed = graded > 0 && correct * 100 >= graded * PASS_MARK;
    const pct = graded ? displayPercent((correct * 100) / graded) : 0;

    // persist stats
    st.attempts = Math.min(Number.MAX_SAFE_INTEGER - 1, (st.attempts || 0) + 1);
    st.best = Math.max(st.best || 0, pct);
    st.worst = st.worst == null ? pct : Math.min(st.worst, pct);
    st.history = [...(st.history || []), pct].slice(-30);
    st.tallies = readTallies(st.tallies, st.history, st.attempts);
    st.tallies[st.attempts] = [correct, wrong, skip];
    const topics = groupTopics();
    const previous = readTopicHistory(st.topicHistory, st.tallies);
    if (graded) {
      previous[st.attempts] = [...topics.values()].filter((row) => row.attempted)
        .map((row) => [row.topic, row.correct, row.attempted]);
    }
    if (Object.keys(previous).length) st.topicHistory = previous;
    else delete st.topicHistory;
    st.histAt = [...(st.histAt || []), Date.now()].slice(-30);
    st.lastPct = pct;
    // A second tab may have finished this quiz, even while the dialog was open.
    const currentQuiz = !S.copyOnly && retireQuiz(previousStats);
    $("scoreNotice").hidden = currentQuiz || !!S.copyOnly;
    if (currentQuiz) {
      // If removal failed, the durable quiz is still visible to other tabs.
      // Remember only that ID with the grade, even across a later tab-only run.
      const pending = storedAttempt(temporary.get(LS.session), "attemptId");
      if (pending && (pending === attemptId || closedQuiz(pending))) st.closedAttempt = pending;
      saveStats(st);
    }

    showResults({ correct, wrong, skip, pct, passed, topics });
  }

  // Match the study areas in the README using the stem alone. Options can
  // mention unrelated topics as distractors and must never affect the score.
  const TOPICS = [
    ["Forms & Fields", /\b(?:form (?:designer|layout|view)s?|field types?|dictionary entr(?:y|ies))\b/],
    ["Business Rules", /\bbusiness rules?\b/],
    ["Client Scripts", /\b(?:client scripts?|onchange|onload|onsubmit|oncelledit|g_form|glideform)\b/],
    ["Server Scripts", /\b(?:server scripts?|gliderecord|glideajax|glideaggregate|glidesystem|script includes?)\b|\bgs\./],
    ["Update Sets & Source Control", /\b(?:update sets?|source control|git|branches|repositories)\b/],
    ["Integrations", /\b(?:rest(?:ful)? (?:apis?|messages?|endpoints?)|soap|webhooks?|web services?|integrationhub)\b/],
    ["Application Scope", /\b(?:application scope|cross[- ]scope|scoped applications?|namespace)\b/],
    ["Flow Designer", /\b(?:flow designer|subflows?|flow triggers?)\b/],
    ["Service Portal", /\b(?:service portal|portal widgets?|widget editor)\b/],
  ];

  function topicOf(q) {
    if (TOPICS.some(([label]) => label === q.topic)) return q.topic;
    const prompt = normKey(q);
    const matches = TOPICS.filter(([, pattern]) => pattern.test(prompt));
    if (matches.length === 0) return "Unclassified";
    return matches.length === 1 ? matches[0][0] : "Mixed topics";
  }

  // A topic row is useful only when its denominator agrees with the raw
  // grade for the same attempt. Equal rounded percentages are insufficient.
  function readTopicHistory(history, tallies) {
    const valid = {};
    if (!history || typeof history !== "object" || Array.isArray(history)) return valid;
    const labels = new Set([...TOPICS.map(([name]) => name), "Unclassified", "Mixed topics"]);
    for (const [id, [right, wrong]] of Object.entries(tallies || {})) {
      const rows = history[id];
      if (!Array.isArray(rows) || !rows.length || rows.length > labels.size) continue;
      const used = new Set();
      let correct = 0, attempted = 0;
      const matches = rows.every((row) => {
        if (!Array.isArray(row) || row.length !== 3) return false;
        const [topic, hits, total] = row;
        if (!labels.has(topic) || used.has(topic) || !Number.isSafeInteger(hits) ||
            !Number.isSafeInteger(total) || total < 1 || hits < 0 || hits > total) return false;
        used.add(topic);
        correct += hits;
        attempted += total;
        return correct <= right && attempted <= right + wrong;
      });
      if (matches && correct === right && attempted === right + wrong) valid[id] = rows;
    }
    return valid;
  }

  function showRecentTopics(history) {
    const attempts = Object.values(history || {});
    const groups = new Map();
    for (const rows of attempts) {
      for (const [topic, correct, attempted] of rows) {
        const row = groups.get(topic) || { topic, correct: 0, attempted: 0 };
        row.correct += correct;
        row.attempted += attempted;
        groups.set(topic, row);
      }
    }
    const focus = document.activeElement;
    const activeTopic = focus?.classList?.contains("topic-shortcut") ? focus.textContent : null;
    $("recentTopics").hidden = !attempts.length;
    $("recentTopicCount").textContent = attempts.length === 1
      ? "1 quiz with topic counts" : `${attempts.length} quizzes with topic counts`;
    const current = renderTopicResults(groups, $("recentTopicRows"), new Set(bankTopics.values()), activeTopic);
    if (activeTopic) (current || $("studyTopic")).focus({ preventScroll: true });
  }

  function groupTopics() {
    const groups = new Map();
    for (const id of S.order) {
      const q = qById(id);
      const topic = topicOf(q);
      const row = groups.get(topic) || { topic, correct: 0, attempted: 0 };
      const grade = gradeOne(q);
      if (grade !== "skip") row.attempted++;
      if (grade === "correct") row.correct++;
      groups.set(topic, row);
    }

    return groups;
  }

  function renderTopicResults(groups, table, availableTopics, activeTopic) {
    let current;
    table.innerHTML = "";
    const rows = [...groups.values()].sort((a, b) => {
      if (!a.attempted || !b.attempted) return b.attempted - a.attempted || a.topic.localeCompare(b.topic);
      return a.correct * b.attempted - b.correct * a.attempted || a.topic.localeCompare(b.topic);
    });
    for (const row of rows) {
      const tr = el("tr");
      const heading = el("th");
      heading.setAttribute("scope", "row");
      if (availableTopics?.has(row.topic)) {
        const choose = el("button", "topic-shortcut");
        choose.textContent = row.topic;
        if (row.topic === activeTopic) current = choose;
        choose.setAttribute("aria-label", `Study ${row.topic}`);
        choose.onclick = () => {
          if (S || !table.contains(tr)) return;
          const topic = $("studyTopic");
          topic.value = row.topic;
          topic.focus();
          refreshStartStats();
        };
        heading.appendChild(choose);
      } else {
        heading.textContent = row.topic;
      }
      tr.appendChild(heading);
      const accuracy = row.attempted ? displayPercent((100 * row.correct) / row.attempted) + "%" : "—";
      for (const value of [row.attempted, row.correct, accuracy]) {
        const cell = el("td");
        cell.textContent = String(value);
        tr.appendChild(cell);
      }
      table.appendChild(tr);
    }
    return current;
  }

  function showResults({ correct, wrong, skip, pct, passed, topics }) {
    $("retryCopy").checked = false;
    $("retryCopyOption").hidden = !!S.copyOnly;
    show("results");
    $("ring").style.setProperty("--p", pct);
    $("scorePct").textContent = pct + "%";
    $("rCorrect").textContent = correct;
    $("rWrong").textContent = wrong;
    $("rSkipped").textContent = skip;
    $("rTime").textContent = fmtTime(S.elapsed);

    // This practice app uses a 70% target on graded answers.
    let verdict, color;
    const graded = correct + wrong;
    const needed = Math.ceil(graded * PASS_MARK / 100);
    $("scoreBasis").textContent = graded
      ? `${correct} correct out of ${graded} graded. The ${PASS_MARK}% target requires ${needed} out of ${graded}.`
      : "Choose “Answer skipped questions” to try again.";
    if (!graded) { verdict = "No answers to grade."; color = "var(--text-dim)"; }
    else if (passed) { verdict = "🎉 Pass-ready! Excellent work."; color = "var(--green)"; }
    else if (correct * 100 >= REVIEW_MARK * graded) { verdict = "👍 Almost there — review the misses."; color = "var(--amber)"; }
    else { verdict = "📖 Keep studying — focus on weak areas."; color = "var(--red)"; }
    const v = $("verdict"); v.textContent = verdict; v.style.color = color;
    $("ring").style.background =
      `conic-gradient(${color} calc(var(--p)*1%), var(--bg-elev2) 0)`;

    renderTopicResults(topics, $("topicRows"));
    buildReview();
    $("verdict").focus();
  }

  function buildReview() {
    const list = $("reviewList");
    list.innerHTML = "";
    const entries = [];
    function appendAnswer(card, id, result) {
      const item = reviewItem(qById(id));
      card.appendChild(item);
      entries.push({ id, item, result });
    }
    const wrongs = S.order.filter((id) => gradeOne(qById(id)) === "wrong");
    const skips = S.order.filter((id) => gradeOne(qById(id)) === "skip");
    const flagged = S.order.filter((id) => S.flagged.has(id));
    renderFocusSets();
    const skipped = $("retrySkippedBtn");
    skipped.classList.toggle("hidden", !skips.length);
    skipped.disabled = !skips.length;
    skipped.textContent = `Answer skipped questions (${skips.length})`;
    const retry = $("retryFlaggedBtn");
    retry.classList.toggle("hidden", !flagged.length);
    retry.disabled = !flagged.length;
    retry.textContent = `Retry flagged questions (${flagged.length})`;

    if (wrongs.length) {
      const card = el("div", "card");
      card.appendChild(el("div", "section-title", `✗ Incorrect (${wrongs.length})`));
      wrongs.forEach((id) => appendAnswer(card, id, "Incorrect"));
      list.appendChild(card);
    }
    if (skips.length) {
      const card = el("div", "card");
      card.appendChild(el("div", "section-title", `– Skipped / unanswered (${skips.length})`));
      skips.forEach((id) => appendAnswer(card, id, "Skipped"));
      list.appendChild(card);
    }
    if (!wrongs.length && !skips.length) {
      const card = el("div", "card");
      card.innerHTML = "<div class='section-title'>Perfect — every graded question correct! 🏆</div>";
      list.appendChild(card);
    }
    // Missed and skipped flags already appear in the sections above.
    const correctFlags = flagged.filter((id) => gradeOne(qById(id)) === "correct");
    if (correctFlags.length) {
      const card = el("div", "card");
      card.appendChild(el("div", "section-title", `Flagged and correct (${correctFlags.length})`));
      correctFlags.forEach((id) => appendAnswer(card, id, "Correct"));
      list.appendChild(card);
    }
    const extend = connectReview(list, entries);
    const more = $("moreAnswersBtn");
    const remaining = S.order.filter((id) => !S.flagged.has(id) && gradeOne(qById(id)) === "correct");
    more.hidden = more.disabled = !remaining.length;
    more.textContent = `Show remaining correct answers (${remaining.length})`;
    const graded = S;
    more.onclick = () => {
      if (S !== graded || !S.finished || more.disabled) return;
      more.hidden = more.disabled = true;
      // Build these answers only on request. Leave the existing review
      // elements, keyboard targets and practice choices in place.
      const first = entries.length;
      const card = el("div", "card");
      card.appendChild(el("div", "section-title", `Other correct answers (${remaining.length})`));
      remaining.forEach((id) => appendAnswer(card, id, "Correct"));
      list.appendChild(card);
      if (extend) extend(first);
      else connectReview(list, entries, true);
    };
  }

  function connectReview(list, entries, focusFirst = false) {
    const attempt = S;
    const target = $("reviewTarget");
    const jump = $("reviewJumpBtn");
    target.innerHTML = "";
    $("reviewJump").classList.toggle("hidden", !entries.length);
    jump.disabled = !entries.length;
    target.disabled = !entries.length;
    const practice = $("practiceSelectionBtn");
    const saveSet = $("practiceExport");
    const setStatus = $("practiceExportStatus");
    setStatus.textContent = "";
    saveSet.disabled = true;
    saveSet.onclick = null;
    const count = $("practiceSelection");
    const clear = $("practiceClearBtn");
    const group = $("practiceGroupChoice");
    const add = $("practiceGroupBtn");
    group.innerHTML = "";
    $("practiceGroup").classList.add("hidden");
    clear.onclick = add.onclick = null;
    clear.disabled = add.disabled = group.disabled = true;
    practice.disabled = true;
    practice.onclick = jump.onclick = list.onkeydown = null;
    count.textContent = "No questions selected for practice.";
    list.removeAttribute("aria-describedby");
    if (!entries.length) return;
    list.setAttribute("aria-describedby", "reviewKeys");
    // Match the sections on screen, but identify each question by its
    // position in the learner's shuffled attempt as well as its bank ID.
    const positions = new Map(S.order.map((id, i) => [id, i + 1]));
    const reviewItems = new Map();
    const selected = new Set();
    const selectors = new Map();
    const choices = new Map();
    const groups = new Map();
    function showSelection() {
      setStatus.textContent = "";
      saveSet.disabled = practice.disabled = clear.disabled = !selected.size;
      count.textContent = selected.size
        ? `${selected.size} question${selected.size === 1 ? "" : "s"} selected for practice.`
        : "No questions selected for practice.";
    }
    function changeSelection(ids, checked) {
      if (S !== attempt || !S.finished || !ids) return;
      for (const id of ids) choices.get(id)(checked);
      showSelection();
    }
    clear.onclick = () => {
      if (S !== attempt || !S.finished || !selected.size) return;
      changeSelection(selected, false);
      target.focus();
    };
    add.onclick = () => changeSelection(groups.get(group.value), true);
    const selectedIds = () => attempt.order.filter((id) => selected.has(id));
    saveSet.onclick = () => {
      if (S !== attempt || !S.finished || !selected.size) return;
      const order = selectedIds();
      const quiz = {
        mode: "practice", order, answers: {}, flagged: [], revealed: [],
        revisions: order.map((id) => revisions.get(id)),
        idx: 0, elapsed: 0, shuffleMap: selectedShuffleMap(attempt, order),
        showCounts: !!attempt.showCounts,
      };
      downloadQuiz(quiz, $("practiceDownload"), setStatus);
    };
    practice.onclick = () => {
      if (S !== attempt || !S.finished || !selected.size) return;
      const ids = selectedIds();
      retryQuestions(ids, { keepOrder: true, mode: "practice" });
    };
    function addTarget({ id, item, result }, index) {
      const flag = S.flagged.has(id) ? " · Flagged" : "";
      const label = `Question ${positions.get(id)} · #${id} · ${result}${flag}`;
      const option = el("option");
      option.value = String(index);
      option.textContent = label;
      target.appendChild(option);
      const pick = el("label", "check-row practice-pick");
      const box = el("input");
      box.type = "checkbox";
      box.setAttribute("aria-label", `Include question ${positions.get(id)} (#${id}) in practice`);
      selectors.set(box, index);
      choices.set(id, (checked) => {
        box.checked = checked;
        if (checked) selected.add(id);
        else selected.delete(id);
        option.textContent = label + (checked ? " · Selected" : "");
        item.setAttribute("aria-label", option.textContent);
      });
      box.onchange = () => changeSelection([id], box.checked);
      if (result !== "Correct") {
        const name = bankTopics.get(id);
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push(id);
      }
      pick.appendChild(box);
      pick.appendChild(el("span", "", "Include in practice"));
      item.children[0].appendChild(pick);
      item.tabIndex = -1;
      item.setAttribute("role", "group");
      item.setAttribute("aria-label", label);
      item.setAttribute("aria-describedby", "reviewKeys");
      item.setAttribute("aria-keyshortcuts", "Space");
      reviewItems.set(item, { index, box });
    }
    entries.forEach(addTarget);
    if (groups.size) {
      for (const [name, ids] of groups) {
        const option = el("option");
        option.value = name;
        option.textContent = `${name} (${ids.length})`;
        group.appendChild(option);
      }
      group.value = groups.keys().next().value;
      group.disabled = add.disabled = false;
      $("practiceGroup").classList.remove("hidden");
    }
    target.value = "0";
    function visit(index) {
      if (S !== attempt || !S.finished || !entries[index]) return;
      const { item } = entries[index];
      target.value = String(index);
      item.focus({ preventScroll: true });
      item.scrollIntoView({ block: "start" });
    }
    jump.onclick = () => visit(Number(target.value));
    list.onkeydown = (event) => {
      if (S !== attempt || !S.finished || event.defaultPrevented || event.isComposing ||
          event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
      if (event.key === "Escape" && selectors.has(event.target)) {
        event.preventDefault();
        target.value = String(selectors.get(event.target));
        target.focus();
        return;
      }
      // Let links and retry buttons within a review keep their native keys.
      const review = reviewItems.get(event.target);
      if (review && event.key === " ") {
        event.preventDefault();
        if (!event.repeat) {
          review.box.checked = !review.box.checked;
          review.box.onchange();
        }
        return;
      }
      const current = event.target === list ? -1 : review?.index;
      if (current === undefined) return;
      switch (event.key) {
        case "ArrowDown": visit(Math.min(entries.length - 1, current + 1)); break;
        case "ArrowUp": visit(Math.max(0, current - 1)); break;
        case "Home": visit(0); break;
        case "End": visit(entries.length - 1); break;
        case "Escape": target.focus(); break;
        default: return;
      }
      event.preventDefault();
    };
    if (focusFirst) visit(0);
    return (first) => {
      for (let i = first; i < entries.length; i++) addTarget(entries[i], i);
      visit(first);
    };
  }

  function reviewItem(q) {
    const wrap = el("div", "review-item");
    const flag = S.flagged.has(q.id) ? "⚑ Flagged · " : "";
    wrap.appendChild(el("div", "review-q", `${flag}#${q.id} · ${escapeHtml(displayText(q))}`));
    if (q.image) {
      const figure = el("figure", "qimage");
      renderImage(q, figure);
      wrap.appendChild(figure);
    }
    const sel = S.answers[q.id] || [];
    const correctTxt = q.correct
      .map((l) => `${l}) ${escapeHtml((q.options.find((o) => o.letter === l) || {}).text || "")}`)
      .join("  ·  ");
    wrap.appendChild(el("div", "review-line", `<span class="tag-ok">Correct:</span> ${correctTxt}`));
    if (sel.length) {
      const yourTxt = sel
        .map((l) => `${l}) ${escapeHtml((q.options.find((o) => o.letter === l) || {}).text || "")}`)
        .join("  ·  ");
      const tag = gradeOne(q) === "correct" ? "tag-ok" : "tag-no";
      wrap.appendChild(el("div", "review-line", `<span class="${tag}">Your answer:</span> ${yourTxt}`));
    } else {
      wrap.appendChild(el("div", "review-line muted", "Not answered"));
    }
    return wrap;
  }

  // ---------- results actions ----------
  function renderFocusSets() {
    const choices = $("focusChoices");
    choices.innerHTML = "";
    const groups = new Map();
    const completed = S;
    for (const id of S.order) {
      const q = qById(id);
      if (gradeOne(q) === "correct") continue;
      const name = topicOf(q);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(id);
    }
    $("focusSet").classList.toggle("hidden", groups.size === 0);
    // Keep ties in the original quiz order and preserve order within each group.
    for (const [name, ids] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
      const button = el("button", "btn-ghost");
      button.textContent = `${name} (${ids.length})`;
      button.setAttribute("aria-label", `Practice ${name}, ${ids.length} ${ids.length === 1 ? "question" : "questions"}`);
      button.onclick = () => {
        if (S !== completed || !S.finished) return;
        retryQuestions(ids, { keepOrder: true, mode: "practice" });
      };
      choices.appendChild(button);
    }
  }

  function selectedShuffleMap(attempt, ids) {
    const shuffleMap = {};
    for (const id of ids) {
      if (attempt.shuffleMap[id]) shuffleMap[id] = attempt.shuffleMap[id];
    }
    return shuffleMap;
  }

  function retryQuestions(ids, { keepOrder = false, mode = S.mode } = {}) {
    // A focused retry can stay out of the learner's score history even
    // when the original attempt was saved. Copies never switch back.
    const copyOnly = S.copyOnly || !!$("retryCopy").checked;
    if (copyOnly) {
      savedQuiz = attemptId = undefined;
      clearQuizNotices();
    } else if (!replaceQuiz()) return;
    // A retry can reshuffle questions independently of the choices.
    // Carry only the displayed options of the questions being retried.
    const shuffleMap = selectedShuffleMap(S, ids);
    S = {
      copyOnly, mode, order: keepOrder ? ids : shuffle(ids), answers: {},
      flagged: new Set(keepOrder ? ids.filter((id) => S.flagged.has(id)) : []),
      idx: 0, elapsed: 0, shuffleMap, finished: false, revealed: new Set(),
      showCounts: S.showCounts,
    };
    show("quiz"); startTimer(); renderQuestion(); saveSession();
  }
  $("retryWrongBtn").onclick = () => {
    if (!S?.finished) return;
    const wrongs = S.order.filter((id) => gradeOne(qById(id)) === "wrong");
    if (!wrongs.length) { toast("No wrong answers to retry 🎉"); return; }
    retryQuestions(wrongs);
  };
  $("retrySkippedBtn").onclick = () => {
    if (!S?.finished) return;
    const skipped = S.order.filter((id) => gradeOne(qById(id)) === "skip");
    if (skipped.length) retryQuestions(skipped, { keepOrder: true });
  };
  $("retryFlaggedBtn").onclick = () => {
    if (!S?.finished) return;
    const flagged = S.order.filter((id) => S.flagged.has(id));
    if (flagged.length) retryQuestions(flagged);
  };
  $("reviewBtn").onclick = () => {
    $("reviewList").focus({ preventScroll: true });
    $("reviewList").scrollIntoView({ block: "start" });
  };
  $("newBtn").onclick = () => { S = null; refreshStartStats(); show("start"); $("startBtn").focus(); };

  // Keep the top question count in sync with the type + dedupe filters.
  ["studyTopic", "dedupe", "incSingle", "incMulti", "missedOnly"].forEach((id) =>
    $(id).addEventListener("change", refreshStartStats)
  );

  // ---------- start buttons ----------
  // A new session replaces the old one only once buildOrder has succeeded.
  $("startBtn").onclick = () => startSession(null);
  $("resumeBtn").onclick = () => resumeQuiz(false);
  $("resumeCopyBtn").onclick = () => resumeQuiz(true);
  $("discardQuizBtn").onclick = () => {
    const visible = listedQuiz;
    if (S || !BANK.length || visible === null || temporary.has(LS.session) ||
        $("screen-start").classList.contains("hidden")) return;
    if (!confirm("Discard the saved quiz in this browser? This cannot be undone. Your scores will stay.")) return;
    if (S) return;
    let message;
    try {
      // A storage event can update the row while the prompt is open, or arrive late.
      if (temporary.has(LS.session) || visible !== listedQuiz || localStorage.getItem(LS.session) !== visible) {
        message = "The saved quiz changed. Review it before trying again.";
      } else {
        localStorage.removeItem(LS.session);
        recent.set(LS.session, null);
        message = "Saved quiz removed. Your scores are unchanged.";
      }
    } catch {
      message = "Could not remove the saved quiz. Check browser storage and try again.";
    }
    refreshStartStats();
    const status = $("storageStatus");
    status.textContent = message;
    status.hidden = false;
    status.focus();
  };
  function resumeQuiz(copyOnly) {
    if (S || $("screen-start").classList.contains("hidden")) return;
    const raw = readSaved(LS.session);
    // A storage event may still be queued. Follow edits to the same
    // attempt, but never start a replacement from the old Resume row.
    const shown = storedAttempt(listedQuiz, "attemptId");
    if (listedQuiz !== null && raw !== listedQuiz && (!shown || shown !== storedAttempt(raw, "attemptId"))) {
      $("replaceNotice").hidden = false;
      return refreshStartStats();
    }
    const sess = peekSession(raw);
    if (!sess) return refreshStartStats();
    if (sess.updated || sess.removed) {
      const count = sess.updated;
      const changes = [];
      if (sess.removed) {
        changes.push(sess.removed === 1 ? "One question was removed." : sess.removed + " questions were removed.");
        changes.push("The quiz will have " + sess.order.length + (sess.order.length === 1 ? " question." : " questions."));
      }
      if (count) changes.push(count === 1 ? "One question has changed." : count + " questions have changed.");
      if (copyOnly) {
        changes.push(count
          ? "Open a copy with the updated answers cleared? Your saved quiz will stay unchanged."
          : "Open a shorter copy? Your saved quiz will stay unchanged.");
      } else {
        changes.push(count ? "Resume and clear answers to the updated questions only?" : "Resume the shorter quiz?");
      }
      if (!confirm(changes.join(" "))) return;
      if (readSaved(LS.session) !== raw || closedQuiz(sess.attemptId)) {
        $("replaceNotice").hidden = false;
        return refreshStartStats();
      }
    }
    if (!copyOnly) followQuiz(raw, sess.attemptId);
    startSession(sess, copyOnly);
  }
  // Keep the question DOM and partial answers in place while the quiz is
  // hidden. Resuming the same tab must not restart or reshuffle anything.
  function pauseQuiz(focus) {
    if (!S || S.finished || !clock) return;
    saveSession();
    stopTimer();
    showPaused(focus);
  }
  function showPaused(focus) {
    $("pausedInfo").textContent = `Question ${S.idx + 1} of ${S.order.length} · Time ${fmtTime(S.elapsed)}`;
    $("quizExportStatus").textContent = "";
    show("paused");
    if (focus) $("pausedTitle").focus();
  }
  $("pauseBtn").onclick = () => pauseQuiz(true);
  $("continueBtn").onclick = () => {
    if (!S || S.finished || $("screen-paused").classList.contains("hidden")) return;
    canSaveQuiz();
    show("quiz");
    startTimer();
    if (S.openPending) {
      S.openPending = false;
      renderQuestion();
    } else $("qText").focus();
  };
  $("pauseHomeBtn").onclick = () => $("homeBrand").click();

  $("homeBrand").onclick = () => {
    if (!BANK.length) {
      if (!$("bankRetryBtn").disabled) $("bankRetryBtn").focus();
      return;
    }
    saveSession();
    if (S && !S.finished && savedQuiz === undefined) {
      const message = S.copyOnly
        ? "Leave this copy? Download the paused quiz first to keep your changes."
        : "Another tab changed the saved quiz. Leave this attempt without saving it?";
      if (!confirm(message)) return;
    }
    stopTimer();
    S = null;
    refreshStartStats();
    show("start");
    ($("resumeRow").classList.contains("hidden") ? $("startBtn") : $("resumeBtn")).focus();
  };

  // ---------- keyboard ----------
  // A device preference. Restoring a quiz must not re-enable character
  // shortcuts or change the keyboard layout the learner chose on this device.
  function applyLetterMode(mode) {
    const value = mode === "physical" || mode === "off" ? mode : "typed";
    $("letterMode").value = value;
    $("letterHint").hidden = value === "off";
    $("flagHint").hidden = value === "off";
    if (value === "typed") $("flagBtn").setAttribute("aria-keyshortcuts", "Shift+F");
    else $("flagBtn").removeAttribute("aria-keyshortcuts");
  }
  $("letterMode").onchange = () => {
    applyLetterMode($("letterMode").value);
    writeSaved(LS.letterMode, $("letterMode").value);
  };
  function letterShortcut(event) {
    const mode = $("letterMode").value;
    if (mode === "off") return "";
    if (mode === "physical" && event.code && event.code !== "Unidentified") {
      return /^Key[A-Z]$/.test(event.code) ? event.code.slice(3) : "";
    }
    return /^[a-z]$/i.test(event.key) ? event.key.toUpperCase() : "";
  }

  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing || e.altKey) return;
    const target = e.target;
    if (e.ctrlKey || e.metaKey) {
      const undo = $("undoChoiceBtn");
      const redo = $("redoChoiceBtn");
      if (!S || S.finished || !clock || (e.ctrlKey && e.metaKey) ||
          target.isContentEditable || (target !== undo && target !== redo && target !== $("qText") &&
          !$("qOptions").contains(target))) return;
      const key = letterShortcut(e);
      if (key !== "Z" && !(key === "Y" && !e.shiftKey)) return;
      const button = key === "Y" || e.shiftKey ? redo : undo;
      if (button.hidden) return;
      e.preventDefault();
      if (!e.repeat) button.click();
      return;
    }
    // Focus can move onto a different action while Enter is still down.
    if (e.key === "Enter" && target.closest?.("button, a[href], summary")) {
      if (e.repeat) e.preventDefault();
      return;
    }
    if (!S || S.finished || $("screen-quiz").classList.contains("hidden")) return;
    if (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
    if (e.key === "Escape" && !$("gridPanel").classList.contains("hidden")) {
      e.preventDefault();
      closeGrid();
      $("gridToggle").focus();
      return;
    }
    const k = letterShortcut(e);
    const grid = $("grid");
    if (!$("gridPanel").classList.contains("hidden") && grid.contains(target)) {
      if (e.shiftKey && k === "F" && target.dataset.question) {
        e.preventDefault();
        if (!e.repeat) toggleFlag(Number(target.dataset.question));
      } else {
        moveGridFocus(e, grid);
      }
      return;
    }
    // Filters and other overview controls must not edit the question behind them.
    if ($("gridPanel").contains(target)) return;
    const q = curQ();
    const option = /^[A-J]$/.test(k) && q.options.some((o) => o.letter === k);
    let action;
    if (k === "F" && (e.shiftKey || !option)) action = () => $("flagBtn").click();
    else if (option) action = () => selectOption(q, k);
    else if (e.key === "ArrowRight" || e.key === "Enter") {
      action = () => {
        if (S.idx === S.order.length - 1) $("nextBtn").focus();
        else go(1);
      };
    } else if (e.key === "ArrowLeft") action = () => go(-1);
    else return;
    e.preventDefault();
    if (!e.repeat) action();
  });

  // ---------- screen switch ----------
  function show(name) {
    if (name !== "start") cancelImports();
    showStorageChoices();
    $("copyNotice").hidden = !S?.copyOnly;
    if (name === "start" || name === "results") closeGrid();
    ["start", "quiz", "paused", "results"].forEach((s) =>
      $("screen-" + s).classList.toggle("hidden", s !== name)
    );
  }

  // ---------- boot ----------
  applyTheme(readSaved(LS.theme) || "dark", false);
  applyLetterMode(readSaved(LS.letterMode));
  // Keep the original controls and event handlers in place during a retry.
  let loading = false;
  async function loadQuestions(retry) {
    if (loading || BANK.length) return;
    loading = true;
    const panel = $("bankLoading");
    const button = $("bankRetryBtn");
    const status = $("bankStatus");
    button.disabled = true;
    panel.setAttribute("aria-busy", "true");
    $("bankHint").classList.add("hidden");
    $("screen-start").classList.add("hidden");
    status.textContent = "Loading questions…";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch("questions.json", {
        cache: retry ? "reload" : "default",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      BANK = validateBank(await response.json());
      revisions = new Map(BANK.map((q) => [q.id, questionRevision(q)]));
      questionsById = new Map(BANK.map((q) => [q.id, q]));
      loadStudyTopics();
      refreshStartStats();
      panel.classList.add("hidden");
      $("screen-start").classList.remove("hidden");
      if (retry) {
        const resume = !$("resumeRow").classList.contains("hidden");
        $(resume ? "resumeBtn" : "startBtn").focus();
      }
    } catch (error) {
      BANK = [];
      questionsById.clear();
      panel.classList.remove("hidden");
      $("screen-start").classList.add("hidden");
      const reason = controller.signal.aborted ? "The request timed out." : error?.message;
      status.textContent = "Could not load questions. " + (reason || "Try again.");
      $("bankHint").classList.remove("hidden");
      button.classList.remove("hidden");
      button.disabled = false;
      if (retry) button.focus();
    } finally {
      clearTimeout(timeout);
      panel.setAttribute("aria-busy", "false");
      loading = false;
    }
  }
  $("bankRetryBtn").onclick = () => loadQuestions(true);
  loadQuestions(false);

  window.addEventListener("storage", (event) => {
    if (!BANK.length || (temporary.has(LS.session) && event.key !== LS.stats)) return;
    if (event.key !== LS.session && event.key !== LS.stats && event.key !== null) return;
    if (!S) refreshStartStats();
    else if (!S.finished) canSaveQuiz();
  });

  // Switching tabs saves the last fraction of a second but leaves the clock
  // running. Time spent on a different page in this tab is a break.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && clock) saveSession();
  });
  window.addEventListener("pagehide", (event) => {
    cancelImports();
    if (event.persisted) pauseQuiz(false);
    else if (clock) saveSession();
  });
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted || !BANK.length) return;
    if (!S) {
      refreshStartStats();
    } else if (!S.finished) {
      // A cached document can miss another tab's storage event.
      canSaveQuiz();
      if (!clock) $("pausedTitle").focus();
    }
  });
})();
