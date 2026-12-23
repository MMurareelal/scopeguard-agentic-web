/**
 * Deterministic scope estimation & pricing engine (zero LLM calls).
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

import { findAllTerms, findMatch, isNegated, wholeWordRegex } from "./text-match.js";

/**
 * Effort buffer by scope-risk score: the first rule whose minRiskScore the score reaches
 * applies. Exported so the Rate Desk publishes the same numbers the estimate uses.
 */
export const BUFFER_RULES = Object.freeze([
  Object.freeze({ level: "high", minRiskScore: 40, multiplier: 1.25 }),
  Object.freeze({ level: "medium", minRiskScore: 20, multiplier: 1.15 }),
  Object.freeze({ level: "low", minRiskScore: 0, multiplier: 1.0 })
]);

/** The recommended payment schedule, as shares of the milestone basis. */
export const MILESTONE_SPLIT = Object.freeze([
  Object.freeze({ name: "Milestone 1: Kickoff & Architecture", sharePct: 40 }),
  Object.freeze({ name: "Milestone 2: Working Staging Demo", sharePct: 30 }),
  Object.freeze({ name: "Milestone 3: QA, Final Delivery & IP Transfer", sharePct: 30 })
]);

/** A visitor-entered USD to INR rate outside this range is ignored as a typo. */
export const USD_TO_INR_LIMITS = Object.freeze({ min: 1, max: 1000 });

/** The most answers one estimate takes. */
export const MAX_ANSWERS = 20;

/** The question for a brief in which no known feature was found. */
export const UNSCOPED_QUESTION = "What should v1 include? Name each feature, such as sign-in, payments or an admin area.";

/**
 * The code of a clarifying question: ASK_ and the rule pack ID in upper case, such as
 * ASK_AUTH for the "auth" module or ASK_VAGUE_SCOPE for the "vague_scope" signal.
 *
 * :param id: The module or signal ID.
 * :return: The code.
 */
export function questionCode(id) {
  return "ASK_" + String(id).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/**
 * Read answers into a map of question code to choice ID, keeping the first answer to a
 * question. Anything that isn't {code, choice} with two strings is skipped.
 *
 * :param answers: [{code, choice}], as an agent sends them.
 * :return: Map of code to choice.
 */
function answerMap(answers) {
  const map = new Map();
  for (const a of Array.isArray(answers) ? answers.slice(0, MAX_ANSWERS) : []) {
    if (a && typeof a.code === "string" && typeof a.choice === "string" && !map.has(a.code)) {
      map.set(a.code, a.choice);
    }
  }
  return map;
}

/** The buffer multiplier for a risk score. */
function bufferFor(riskScore) {
  return BUFFER_RULES.find((rule) => riskScore >= rule.minRiskScore).multiplier;
}

/**
 * Pick the USD to INR rate: the visitor's when it is a sensible number, else the rule
 * pack's default, with where it came from and how current it is. When the visitor entered
 * a rate that can't be used, the result also carries it as rejectedRate, with a warning.
 *
 * :param visitorRate: The rate the visitor entered, if any.
 * :param rulePack: The rule pack.
 * :return: {usdToInr, source: "visitor" | "rule_pack", asOf, basis, rejectedRate?, warning?}.
 */
export function resolveExchangeRate(visitorRate, rulePack) {
  const n = Number(visitorRate);
  if (visitorRate !== undefined && visitorRate !== null && visitorRate !== "" && Number.isFinite(n)
      && n >= USD_TO_INR_LIMITS.min && n <= USD_TO_INR_LIMITS.max) {
    return { usdToInr: n, source: "visitor", asOf: null, basis: "Entered by the visitor." };
  }
  const prov = rulePack.provenance?.currency || {};
  const fallback = {
    usdToInr: rulePack.currency?.usdToInr ?? 94.6,
    source: "rule_pack",
    asOf: prov.asOf || null,
    basis: prov.basis || "Rule pack default; source not recorded."
  };
  // A rate was entered but can't be used: say so, so the visitor knows their number was
  // set aside rather than seeing the default with no word.
  if (visitorRate !== undefined && visitorRate !== null && visitorRate !== "") {
    fallback.rejectedRate = visitorRate;
    fallback.warning = exchangeRateWarning(visitorRate, fallback.usdToInr);
  }
  return fallback;
}

/**
 * The warning shown when a visitor's USD to INR rate is set aside.
 *
 * :param visitorRate: The rate the visitor entered.
 * :param defaultRate: The rule pack rate used instead.
 * :return: The warning text.
 */
export function exchangeRateWarning(visitorRate, defaultRate) {
  const { min, max } = USD_TO_INR_LIMITS;
  const shown = String(visitorRate).slice(0, 20);
  return `₹${shown} per USD isn't a rate between ${min} and ${max}, so the rule pack default of ₹${defaultRate} per USD is used instead.`;
}

/**
 * Split an amount by MILESTONE_SPLIT in whole dollars. The last milestone takes what
 * rounding leaves, so the milestones always add up to the amount.
 *
 * :param amountUsd: The milestone basis.
 * :return: [{name, sharePct, amountUsd}].
 */
export function splitMilestones(amountUsd) {
  const total = Math.round(amountUsd);
  let assigned = 0;
  return MILESTONE_SPLIT.map((m, i) => {
    const amount = i === MILESTONE_SPLIT.length - 1 ? total - assigned : Math.round(amountUsd * (m.sharePct / 100));
    assigned += amount;
    return { name: m.name, sharePct: m.sharePct, amountUsd: amount };
  });
}

/**
 * Combine the brief's risk with the contract's into the page's one risk score. With no
 * contract to scan, the brief's risk stands alone: averaging it with an empty contract's
 * 0 would halve it.
 *
 * :param scopeRiskScore: The brief's risk score, 0-100.
 * :param clauseRiskScore: The contract's clause risk score, 0-100.
 * :param hasContract: Whether any contract text was given.
 * :return: {score, level}.
 */
export function combineRisk(scopeRiskScore, clauseRiskScore, hasContract) {
  const score = hasContract
    ? Math.min(100, Math.round(scopeRiskScore * 0.5 + clauseRiskScore * 0.5))
    : Math.min(100, scopeRiskScore);
  return { score, level: score >= 50 ? "HIGH" : score >= 25 ? "MEDIUM" : "LOW" };
}

// --- Brief fit: is this a web brief, in English, that the rules can read? ----------------

// Common English words, and common words of other languages that a brief may be written
// in. Words both share ("a", "in", "die", "son") are left out of both lists.
const ENGLISH_WORDS = new Set(
  ("the and or to for with of on we our my is are be need needs want wants that this it will " +
   "should can from have has you your also which who must like by at as all an i us their its " +
   "would could please looking build create make site page").split(" ")
);
const OTHER_LANGUAGE_WORDS = new Set(
  (
    // Spanish
    "el los las una unos para con por del que es está necesito necesitamos queremos nuestro nuestra página pagina tienda también sin pero muy más quiero " +
    // French
    "le les des une pour avec nous notre votre sont besoin avons dans sur du au aux et qui pas je mon souhaitons voulons " +
    // German
    "der das und ein eine einen mit für wir ich ist sind brauchen unsere unser nicht auch zu von auf möchten " +
    // Portuguese and Italian
    "um não nosso nossa precisamos preciso você também dos das em il gli che di della delle sono abbiamo vogliamo " +
    // Hindi and Urdu, written in Latin letters
    "hai hain mujhe humein hume chahiye aur ke ki ka mein ek ko se bhi kya jisme jismein wala wali karna sakte hona hum " +
    // Indonesian, Malay and Dutch
    "kami yang untuk dengan ini itu saya butuh ingin het een voor wij onze moet ook niet"
  ).split(" ")
);

/**
 * Guess whether a brief is written in English. Deterministic: a brief whose letters are
 * mostly in another script (Devanagari, Arabic, Chinese...) is not, and neither is one with
 * more common words of another language than of English.
 *
 * :param text: The brief.
 * :return: {english: boolean, reason}.
 */
export function detectBriefLanguage(text) {
  const letters = text.match(/\p{L}/gu) || [];
  const latin = text.match(/\p{Script=Latin}/gu) || [];
  if (letters.length >= 10 && latin.length / letters.length < 0.7) {
    return { english: false, reason: "written mostly in a script other than the Latin alphabet" };
  }
  const words = text.toLowerCase().match(/\p{L}+/gu) || [];
  let englishHits = 0;
  let otherHits = 0;
  for (const word of words) {
    if (ENGLISH_WORDS.has(word)) englishHits += 1;
    else if (OTHER_LANGUAGE_WORDS.has(word)) otherHits += 1;
  }
  if ((otherHits >= 2 && englishHits === 0) || (otherHits >= 3 && otherHits > englishHits)) {
    return { english: false, reason: "written mostly in another language" };
  }
  return { english: true, reason: "" };
}

// Real words one letter away from a feature keyword ("strip" from "stripe", "phone" from
// "iphone"), which must not be reported as misspellings.
const NOT_TYPOS = new Set(
  ("gent backed booing commerce director mail filer frame farmer phone lading lunch loin lack sack sore tore " +
   "strip tripe sift vice pane papal oath amps amin resign lading oath outh agen").split(" ")
);

// Words in feature patterns, rather than keywords, that a misspelling may be aiming at.
const PATTERN_WORDS = { email: "api_integrations", payment: "payments", payments: "payments", search: "search", store: "ecommerce", maps: "maps_location" };

/**
 * True when `word` is `target` with one letter left out, one extra letter inside it, or two
 * neighbouring letters swapped.
 */
function isOneSlipFrom(word, target) {
  if (word === target) return false;
  if (word.length === target.length - 1) {
    for (let i = 0; i < target.length; i += 1) {
      if (target.slice(0, i) + target.slice(i + 1) === word) return true;
    }
    return false;
  }
  if (word.length === target.length + 1) {
    // An extra letter inside the word, not at its end, where it would be an inflection.
    for (let i = 1; i < word.length - 1; i += 1) {
      if (word.slice(0, i) + word.slice(i + 1) === target) return true;
    }
    return false;
  }
  if (word.length === target.length) {
    for (let i = 0; i < word.length - 1; i += 1) {
      if (word[i] !== target[i]) {
        return word[i] === target[i + 1] && word[i + 1] === target[i] && word.slice(i + 2) === target.slice(i + 2);
      }
    }
  }
  return false;
}

/**
 * Find words that look like misspelt feature keywords ("paymnt", "logn", "dashbaord"),
 * for features the brief didn't otherwise match. Deterministic: one slip of a keyword of
 * five letters or more, and never a real word on the NOT_TYPOS list or a plural or singular
 * of a keyword.
 *
 * :param text: The brief.
 * :param detectedIds: Ids of the modules already detected.
 * :param rulePack: The rule pack.
 * :return: [{word, likely, moduleId}], at most five.
 */
export function findLikelyTypos(text, detectedIds, rulePack) {
  const targets = new Map();
  for (const mod of rulePack.featureModules || []) {
    for (const keyword of mod.keywords || []) {
      if (/^\p{L}{5,}$/u.test(keyword)) targets.set(keyword.toLowerCase(), mod.id);
    }
  }
  for (const [word, id] of Object.entries(PATTERN_WORDS)) {
    if (!targets.has(word)) targets.set(word, id);
  }
  const found = [];
  const seen = new Set();
  for (const raw of text.toLowerCase().match(/\p{L}+/gu) || []) {
    if (raw.length < 4 || seen.has(raw) || NOT_TYPOS.has(raw) || targets.has(raw)) continue;
    seen.add(raw);
    const stems = [raw, raw.replace(/(?:es|s)$/, "")];
    if (stems.some((w) => targets.has(w) || targets.has(`${w}s`))) continue;
    for (const [target, moduleId] of targets) {
      if (detectedIds.has(moduleId)) continue;
      if (stems.some((w) => w.length >= 4 && isOneSlipFrom(w, target))) {
        found.push({ word: raw, likely: target, moduleId });
        break;
      }
    }
    if (found.length >= 5) break;
  }
  return found;
}

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/**
 * How many things to fix: a number, then at most three words, then a plural. Other numbers
 * aren't counts: "the 500 error", "404 errors", "the Bootstrap 5 menu".
 */
const TASK_COUNT = /\b((?![45]\d\d\b)\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:[a-z-]+\s+){0,3}?(?:bugs|errors|issues|glitches|typos|links|buttons|menus|forms|colou?rs|fonts|headings|icons|images|banners|prices|footers|problems|things|items|fixes|changes|tweaks)\b/i;

/** The longest brief, in words, read as a small task. */
const SMALL_TASK_MAX_WORDS = 60;

/**
 * True when part of a short brief works on a whole feature: a clause with no small fix in it
 * that starts with a verb such as "replace" or "upgrade" and names a feature.
 */
function changesFeature(text, rule, rulePack) {
  const verbs = (rule.featureVerbs || []).join("|");
  if (!verbs) return false;
  const starts = new RegExp(`^\\W*(?:(?:also|please|then|we|need|want|to|you|can|could)\\s+)*(?:${verbs})\\b`, "i");
  return text.split(/[.;!?,\n]|\s(?:and|then|plus|also)\s/i).some((clause) =>
    starts.test(clause)
    && !findMatch(clause, rule.patterns || [], { isRegex: true })
    && (rulePack.featureModules || []).some((mod) => findMatch(clause, mod.keywords) || findMatch(clause, mod.patterns, { isRegex: true })));
}

/**
 * Read a short brief that only fixes or changes something on an existing site ("fix one CSS
 * bug on my checkout page"). Without this, the feature it touches would be priced as if it
 * were being built.
 *
 * :param text: The brief.
 * :param rulePack: The rule pack. Its briefFit.smallTask holds the patterns and hours.
 * :return: The one module to price, or null when the brief builds something, or lists more
 *   tasks than smallTask.maxTasks.
 */
export function detectSmallTask(text, rulePack) {
  const rule = rulePack.briefFit?.smallTask;
  if (!rule || !text || text.split(/\s+/).length > SMALL_TASK_MAX_WORDS) return null;
  if (findMatch(text, rule.buildWords || [], { isRegex: true })) return null;
  const hits = (rule.patterns || []).map((p) => findMatch(text, [p], { isRegex: true })).filter(Boolean);
  if (hits.length === 0) return null;
  if (changesFeature(text, rule, rulePack)) return null;
  // "Fix three bugs" is three tasks, and so is a list of three things to fix.
  const counts = hits.map((hit) => {
    const word = TASK_COUNT.exec(text.slice(hit.index).split(/[.;!?\n]/)[0])?.[1]?.toLowerCase();
    return word ? NUMBER_WORDS[word] || Number(word) : 1;
  });
  const listed = (text.match(/^\s*(?:[-*•]|\d+[.)])\s+/gm) || []).length;
  const tasks = Math.max(1, listed, counts.reduce((a, b) => a + b, 0));
  if (tasks > rule.maxTasks) return null;
  return {
    id: "small_task",
    label: tasks > 1 ? `${rule.label} (${tasks} tasks)` : rule.label,
    hoursMin: rule.hoursMin * tasks,
    hoursMax: rule.hoursMax * tasks,
    answer: null,
    matchedKeywords: [...new Set(hits.map((hit) => hit.text.toLowerCase()))],
    evidence: hits[0].snippet
  };
}

/** Text that ends a page's subject: a new sentence or list item, or "plus", "with", "and a". */
const NEXT_ITEM = /[.;:,\n]|\b(?:plus|also|with|including|then)\b|\band\s+(?!(?:our|its|the|their|my)\b)/i;

/**
 * Find work a web estimate can't stand in for, such as patient records, a game or smart
 * contracts. Core work makes the whole brief unpriceable: its web parts alone would look
 * like a very low quote for the whole thing. A page about such a subject ("a landing page
 * for our NFT marketplace") is still a web page, so there it is only noted. That holds only
 * for the page's own subject: "a landing page for our agency plus a multiplayer game" still
 * asks for a game.
 *
 * :param text: The brief.
 * :param rulePack: The rule pack. Its briefFit.specialistWork lists the kinds of work.
 * :return: [{id, label, core, phrase}], one per kind found.
 */
export function findSpecialistWork(text, rulePack) {
  const fit = rulePack.briefFit || {};
  const all = (patterns) => (patterns || []).flatMap((p) => [...text.matchAll(wholeWordRegex(p, true))])
    .filter((m) => m[0] && !isNegated(text, m.index, m[0].length))
    .sort((a, b) => a.index - b.index);
  const pages = all(fit.informationalSubject).map((m) => m.index + m[0].length);
  // The words between "page for" and the phrase must not start another thing to build.
  const isSubject = (hit) => pages.some((end) => end <= hit.index && !NEXT_ITEM.test(text.slice(end, hit.index)));
  return (fit.specialistWork || []).flatMap((kind) => {
    const hits = all(kind.patterns);
    if (!hits.length) return [];
    const subjects = new Set(hits.filter(isSubject).map((hit) => hit[0].toLowerCase()));
    const asked = kind.core ? hits.find((hit) => !subjects.has(hit[0].toLowerCase())) : null;
    return [{ id: kind.id, label: kind.label, core: Boolean(asked), phrase: (asked || hits[0])[0].replace(/\s+/g, " ") }];
  });
}

/**
 * Says whether Fairscope can price a brief, and how far to trust the estimate.
 *
 * - not_priced: the brief asks for work that isn't a web or app build (a logo, a video,
 *   bookkeeping) and shows no web work, it needs specialist work that web hours can't stand
 *   in for (patient records, a game), or it isn't in English and no feature was read.
 *   Fairscope gives no estimate for it.
 * - low_confidence: some of the brief couldn't be read (another language, likely
 *   misspellings) or part of it isn't web work. The estimate covers only what was read.
 * - ok: nothing to flag.
 *
 * :param text: The brief.
 * :param detectedModules: The modules analyzeScope detected (general_mvp when none).
 * :param rulePack: The rule pack.
 * :return: {status, priced, reason, notes, language, nonWebWork, likelyTypos,
 *   specialistWork}.
 */
export function assessBriefFit(text, detectedModules, rulePack) {
  const fit = rulePack.briefFit || {};
  const realModules = detectedModules.filter((m) => m.id !== "general_mvp");
  const notes = [];
  const result = { status: "ok", priced: true, reason: "", notes, language: "en", nonWebWork: [], likelyTypos: [], specialistWork: [] };
  if (!text) return result;

  const language = detectBriefLanguage(text);
  const nonWeb = (fit.nonWebWork || [])
    .map((pattern) => findMatch(text, [pattern], { isRegex: true }))
    .filter(Boolean)
    .map((hit) => hit.text.replace(/\s+/g, " "));
  result.nonWebWork = nonWeb.filter((w, i) => nonWeb.findIndex((v) => v.toLowerCase() === w.toLowerCase()) === i);

  const weak = new Set((fit.weakKeywords || []).map((k) => k.toLowerCase()));
  const isWeak = (word) => weak.has(word) || weak.has(word.replace(/(?:es|s)$/, ""));
  const strongModule = realModules.some((m) => m.id !== "small_task" && m.matchedKeywords.some((word) => !isWeak(word)));
  const webBuild = Boolean(findMatch(text, fit.webBuildPatterns || [], { isRegex: true }));

  if (!language.english) {
    result.language = "other";
    if (realModules.length === 0) {
      result.status = "not_priced";
      result.priced = false;
      result.reason = `This brief looks like it is ${language.reason}. Fairscope's feature rules read English only, so it gives no estimate. Translate the brief into English and run it again.`;
      return result;
    }
    notes.push(
      `This brief looks like it is ${language.reason}, so only the English feature words in it were read (${realModules.map((m) => m.label).join(", ")}). The estimate may leave work out: translate the brief for a full estimate.`
    );
  }

  if (result.nonWebWork.length > 0) {
    const quoted = result.nonWebWork.map((w) => `“${w}”`);
    const named = quoted.length > 1 ? `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}` : quoted[0];
    if (!webBuild && !strongModule) {
      result.status = "not_priced";
      result.priced = false;
      result.reason = `This brief asks for ${named}, and that isn't a web or app build. Fairscope prices web and app projects only, so it gives no estimate rather than pricing it as a website.`;
      return result;
    }
    notes.push(`${named} ${result.nonWebWork.length > 1 ? "aren't" : "isn't"} web work, so ${result.nonWebWork.length > 1 ? "they aren't" : "it isn't"} in this estimate. Quote it separately.`);
  }

  result.specialistWork = findSpecialistWork(text, rulePack);
  const core = result.specialistWork.filter((w) => w.core);
  if (core.length > 0) {
    const named = core.map((w) => `${w.label} (“${w.phrase}”)`).join(", ");
    result.status = "not_priced";
    result.priced = false;
    result.reason = `This brief includes ${named}. That is specialist work Fairscope's web hours don't cover, so a web estimate would come out far too low and it gives none. Get a specialist quote for that part, and run the web parts here on their own.`;
    return result;
  }
  for (const work of result.specialistWork) {
    notes.push(`“${work.phrase}” needs specialist work (${work.label}) that isn't in this estimate. Quote it separately.`);
  }

  if (language.english) {
    result.likelyTypos = findLikelyTypos(text, new Set(realModules.map((m) => m.id)), rulePack);
    if (result.likelyTypos.length > 0) {
      const list = result.likelyTypos.map((t) => `“${t.word}” (${t.likely}?)`).join(", ");
      notes.push(`Possible misspellings: ${list}. Fairscope matches exact words, so those features aren't in the estimate. Fix the spelling and run it again.`);
    }
  }

  if (notes.length > 0) result.status = "low_confidence";
  return result;
}

export function analyzeScope(briefText, options = {}, rulePack) {
  if (!rulePack) throw new Error("rulePack is required");
  const text = String(briefText || "").trim();
  const level = ["junior", "mid", "senior"].includes(options.level) ? options.level : "mid";
  // An offered budget of $0 is an offer (of free work), not a missing budget.
  const rawBudget = options.budgetUsd;
  const budgetUsd = rawBudget !== undefined && rawBudget !== null && rawBudget !== ""
    && Number.isFinite(Number(rawBudget)) && Number(rawBudget) >= 0
    ? Number(rawBudget)
    : null;
  const exchangeRate = resolveExchangeRate(options.usdToInr, rulePack);
  const usdToInr = exchangeRate.usdToInr;

  // Answers to clarifying questions narrow a module's hours to the chosen option's range.
  const answers = answerMap(options.answers);
  const usedCodes = new Set();
  const answered = [];

  const detectedModules = [];
  const smallTask = detectSmallTask(text, rulePack);
  if (smallTask) detectedModules.push(smallTask);
  for (const mod of smallTask ? [] : rulePack.featureModules || []) {
    // keywords match as whole words (with plurals); patterns are regex source for terms a
    // plain keyword can't pin down, such as "search" but not "search engine". A pattern is
    // reported by the words it matched, and the evidence is the module's first match.
    const keywordHits = findAllTerms(text, mod.keywords).map((term) => findMatch(text, [term]));
    const patternHits = (mod.patterns || []).map((p) => findMatch(text, [p], { isRegex: true })).filter(Boolean);
    const hits = [...keywordHits, ...patternHits];
    const matchedKeywords = [...new Set(hits.map((hit) => hit.text.toLowerCase()))];
    if (hits.length > 0) {
      const first = hits.reduce((a, b) => (b.index < a.index ? b : a));
      const code = questionCode(mod.id);
      const option = mod.clarify?.options?.find((o) => o.id === answers.get(code));
      if (option) {
        usedCodes.add(code);
        answered.push({ code, about: mod.label, question: mod.clarify.question, choice: option.id, label: option.label });
      }
      detectedModules.push({
        id: mod.id,
        label: mod.label,
        hoursMin: option ? option.hoursMin : mod.hoursMin,
        hoursMax: option ? option.hoursMax : mod.hoursMax,
        answer: option ? { choice: option.id, label: option.label } : null,
        matchedKeywords,
        evidence: first.snippet
      });
    }
  }

  // Always include baseline discovery + QA if the brief is non-empty and nothing matched
  if (text.length > 0 && detectedModules.length === 0) {
    detectedModules.push({
      id: "general_mvp",
      label: "General Web MVP (unscoped brief — needs breakdown)",
      hoursMin: 20,
      hoursMax: 45,
      matchedKeywords: ["baseline"]
    });
  }

  const baseHoursMin = detectedModules.reduce((acc, m) => acc + m.hoursMin, 0);
  const baseHoursMax = detectedModules.reduce((acc, m) => acc + m.hoursMax, 0);

  const riskSignals = [];
  for (const sig of rulePack.scopeRiskSignals || []) {
    const hit = findMatch(text, sig.patterns, { isRegex: true });
    if (hit) {
      riskSignals.push({
        id: sig.id,
        label: sig.label,
        weight: sig.weight,
        matchedPhrase: hit.term,
        evidence: hit.snippet,
        advice: sig.advice
      });
    }
  }

  // A brief that names no concrete feature can't be priced: flag it as a scope risk
  // instead of quietly falling back to a generic MVP estimate.
  const unscoped = text.length > 0 && detectedModules.length === 1 && detectedModules[0].id === "general_mvp";
  if (unscoped) {
    const completeness = rulePack.briefCompleteness || {};
    riskSignals.unshift({
      id: "unscoped_brief",
      label: completeness.label || "Brief names no concrete features",
      weight: completeness.unscopedWeight ?? 40,
      matchedPhrase: "",
      evidence: text.length > 120 ? `${text.slice(0, 120)}…` : text,
      advice: completeness.advice || "Ask the client for a numbered list of screens, user roles and integrations before quoting."
    });
  }

  const briefFit = assessBriefFit(text, detectedModules, rulePack);

  // Buffer multiplier for high risk/ambiguity
  const riskScore = Math.min(100, riskSignals.reduce((acc, s) => acc + s.weight, 0));
  const bufferMultiplier = bufferFor(riskScore);

  const hoursMin = Math.round(baseHoursMin * bufferMultiplier);
  const hoursMax = Math.round(baseHoursMax * bufferMultiplier);

  const rateBand = rulePack.hourlyRatesUsd?.[level] || { min: 45, max: 85 };
  // Price both ends of the hours range at the tier's mid rate. Multiplying low hours by the
  // low rate and high hours by the high rate compounded two ranges into a 4-5x spread.
  const rateMid = (rateBand.min + rateBand.max) / 2;
  const hoursLikely = Math.round((hoursMin + hoursMax) / 2);
  const feeUsdMin = Math.round(hoursMin * rateMid);
  const feeUsdMax = Math.round(hoursMax * rateMid);
  const feeUsdLikely = Math.round(hoursLikely * rateMid);

  const feeInrMin = Math.round(feeUsdMin * usdToInr);
  const feeInrMax = Math.round(feeUsdMax * usdToInr);
  const feeInrLikely = Math.round(feeUsdLikely * usdToInr);

  let budgetAssessment = "No target budget entered.";
  // A stable code for the same verdict, so an agent can branch on it instead of the prose.
  let budgetStatus = "none";
  if (budgetUsd !== null && feeUsdMin <= 0) {
    budgetStatus = "no_brief";
    budgetAssessment = `Budget of $${budgetUsd.toLocaleString("en-US")} entered, but there is no brief to compare it with yet.`;
  } else if (budgetUsd !== null) {
    budgetStatus =
      budgetUsd < feeUsdMin * 0.75 ? "lowball"
        : budgetUsd < feeUsdMin ? "tight"
        : budgetUsd <= feeUsdMax ? "fair"
        : budgetUsd > feeUsdMax * 3 ? "check"
        : "above";
    if (budgetUsd < feeUsdMin * 0.75) {
      budgetAssessment = `Under-scoped / lowball alert: $${budgetUsd.toLocaleString("en-US")} is significantly below the $${feeUsdMin.toLocaleString("en-US")}–$${feeUsdMax.toLocaleString("en-US")} deterministic estimate.`;
    } else if (budgetUsd < feeUsdMin) {
      budgetAssessment = `Tight budget: $${budgetUsd.toLocaleString("en-US")} sits below the $${feeUsdMin.toLocaleString("en-US")} floor. Trim features or negotiate a phased v1.`;
    } else if (budgetUsd <= feeUsdMax) {
      budgetAssessment = `Fair range: $${budgetUsd.toLocaleString("en-US")} aligns with the $${feeUsdMin.toLocaleString("en-US")}–$${feeUsdMax.toLocaleString("en-US")} estimate.`;
    } else if (budgetUsd > feeUsdMax * 3) {
      budgetAssessment = `Check this figure: $${budgetUsd.toLocaleString("en-US")} is more than three times the $${feeUsdMax.toLocaleString("en-US")} ceiling, which is often a typo or a brief that leaves out most of the work. Confirm the scope before quoting the full amount.`;
    } else {
      budgetAssessment = `Healthy margin: $${budgetUsd.toLocaleString("en-US")} is above the $${feeUsdMax.toLocaleString("en-US")} ceiling — ideal for adding polish, QA, or a 30-day warranty.`;
    }
  }

  const missingInfo = missingInfoFor({ detectedModules, riskSignals, riskScore, bufferMultiplier, baseHoursMin, baseHoursMax, rateMid, rulePack });
  const ignoredAnswers = [...answers]
    .filter(([code]) => !usedCodes.has(code))
    .map(([code, choice]) => ({ code, choice }));

  // Milestones follow the agreed budget when it is fair or better, else the likely fee,
  // so a lowball budget never gets split into lowball milestones.
  const useBudget = budgetUsd !== null && budgetUsd >= feeUsdMin;
  const milestoneBasisUsd = useBudget ? budgetUsd : feeUsdLikely;
  const milestoneBasis = useBudget ? "budget" : "likely_fee";

  return {
    rulePackId: rulePack.id,
    experienceLevel: level,
    usdToInr,
    exchangeRate,
    detectedModules,
    baseHoursRange: { min: baseHoursMin, max: baseHoursMax },
    bufferMultiplier,
    estimatedHours: { min: hoursMin, max: hoursMax, likely: hoursLikely },
    hourlyRateUsd: { ...rateBand, mid: rateMid },
    fairFeeUsd: { min: feeUsdMin, max: feeUsdMax, likely: feeUsdLikely },
    fairFeeInr: { min: feeInrMin, max: feeInrMax, likely: feeInrLikely },
    riskScore,
    riskLevel: riskScore >= 50 ? "HIGH" : riskScore >= 25 ? "MEDIUM" : "LOW",
    riskSignals,
    budgetUsd,
    budgetAssessment: briefFit.priced ? budgetAssessment : `Not priced: ${briefFit.reason}`,
    budgetStatus,
    briefFit,
    missingInfo,
    answered,
    ignoredAnswers,
    milestoneBasisUsd,
    milestoneBasis,
    recommendedMilestones: splitMilestones(milestoneBasisUsd)
  };
}

/**
 * The questions whose answers would make the estimate tighter, most useful first.
 *
 * A module question ("choose") lists options that split the module's hours; answering it
 * with estimate_scope's answers narrows the fee range by up to narrowsBandByUpToUsd. A
 * brief question ("edit_brief") is answered by rewriting the brief: once its wording is
 * gone, the risk buffer may drop. Its narrowsBandByUpToUsd is what dropping it would take
 * off the range, which is 0 when other signals keep the buffer where it is.
 *
 * :return: [{code, kind, about, question, options, narrowsBandByUpToUsd}].
 */
function missingInfoFor({ detectedModules, riskSignals, riskScore, bufferMultiplier, baseHoursMin, baseHoursMax, rateMid, rulePack }) {
  const usd = (hours) => Math.round(hours * bufferMultiplier * rateMid);
  const questions = [];
  const packModules = new Map((rulePack.featureModules || []).map((m) => [m.id, m]));

  for (const mod of detectedModules) {
    if (mod.id === "general_mvp") {
      questions.push({
        code: questionCode("general_mvp"),
        kind: "edit_brief",
        about: mod.label,
        question: UNSCOPED_QUESTION,
        options: [],
        narrowsBandByUpToUsd: usd(mod.hoursMax - mod.hoursMin)
      });
      continue;
    }
    const clarify = packModules.get(mod.id)?.clarify;
    if (mod.answer || !clarify?.options?.length) continue;
    const narrowest = Math.min(...clarify.options.map((o) => o.hoursMax - o.hoursMin));
    questions.push({
      code: questionCode(mod.id),
      kind: "choose",
      about: mod.label,
      question: clarify.question,
      options: clarify.options.map((o) => ({
        choice: o.id,
        label: o.label,
        hoursMin: o.hoursMin,
        hoursMax: o.hoursMax
      })),
      narrowsBandByUpToUsd: usd(mod.hoursMax - mod.hoursMin - narrowest)
    });
  }

  const packSignals = new Map((rulePack.scopeRiskSignals || []).map((sig) => [sig.id, sig]));
  for (const signal of riskSignals) {
    const question = packSignals.get(signal.id)?.question;
    if (!question) continue;
    const lowerBuffer = bufferFor(Math.min(100, riskScore - signal.weight));
    questions.push({
      code: questionCode(signal.id),
      kind: "edit_brief",
      about: signal.label,
      question,
      options: [],
      narrowsBandByUpToUsd: Math.round((baseHoursMax - baseHoursMin) * (bufferMultiplier - lowerBuffer) * rateMid)
    });
  }

  return questions.sort((a, b) => b.narrowsBandByUpToUsd - a.narrowsBandByUpToUsd || a.code.localeCompare(b.code));
}
