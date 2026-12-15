export function normalizeTargetToken(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const IRREGULAR_FORMS_BY_BASE: Record<string, string[]> = {
  arise: ["arose", "arisen"],
  be: ["am", "is", "are", "was", "were", "been", "being"],
  bear: ["bore", "borne", "born"],
  become: ["became"],
  begin: ["began", "begun"],
  break: ["broke", "broken"],
  bring: ["brought"],
  build: ["built"],
  buy: ["bought"],
  catch: ["caught"],
  choose: ["chose", "chosen"],
  come: ["came"],
  cost: ["cost"],
  cut: ["cut"],
  deal: ["dealt"],
  do: ["did", "done", "does"],
  draw: ["drew", "drawn"],
  drive: ["drove", "driven"],
  eat: ["ate", "eaten"],
  fall: ["fell", "fallen"],
  feel: ["felt"],
  fight: ["fought"],
  find: ["found"],
  fly: ["flew", "flown"],
  forget: ["forgot", "forgotten"],
  forgive: ["forgave", "forgiven"],
  freeze: ["froze", "frozen"],
  get: ["got", "gotten"],
  give: ["gave", "given"],
  go: ["went", "gone", "goes"],
  grow: ["grew", "grown"],
  have: ["has", "had"],
  hear: ["heard"],
  hide: ["hid", "hidden"],
  hold: ["held"],
  keep: ["kept"],
  know: ["knew", "known"],
  lead: ["led"],
  leave: ["left"],
  lend: ["lent"],
  lose: ["lost"],
  make: ["made"],
  mean: ["meant"],
  meet: ["met"],
  pay: ["paid"],
  put: ["put"],
  read: ["read"],
  rise: ["rose", "risen"],
  run: ["ran"],
  say: ["said"],
  see: ["saw", "seen"],
  seek: ["sought"],
  sell: ["sold"],
  send: ["sent"],
  set: ["set"],
  shake: ["shook", "shaken"],
  show: ["showed", "shown"],
  shrink: ["shrank", "shrunk"],
  sing: ["sang", "sung"],
  sink: ["sank", "sunk"],
  sit: ["sat"],
  sleep: ["slept"],
  speak: ["spoke", "spoken"],
  spend: ["spent"],
  spread: ["spread"],
  stand: ["stood"],
  steal: ["stole", "stolen"],
  strike: ["struck", "stricken"],
  swear: ["swore", "sworn"],
  sweep: ["swept"],
  swim: ["swam", "swum"],
  take: ["took", "taken"],
  teach: ["taught"],
  tell: ["told"],
  think: ["thought"],
  throw: ["threw", "thrown"],
  understand: ["understood"],
  undergo: ["underwent", "undergone"],
  wake: ["woke", "woken"],
  wear: ["wore", "worn"],
  win: ["won"],
  withdraw: ["withdrew", "withdrawn"],
  write: ["wrote", "written"],
};

const DERIVATION_SUFFIXES = [
  "s",
  "es",
  "ed",
  "d",
  "ing",
  "er",
  "ers",
  "or",
  "ors",
  "est",
  "ly",
  "ity",
  "ties",
  "ness",
  "ment",
  "ments",
  "tion",
  "tions",
  "ation",
  "ations",
  "ition",
  "sion",
  "sions",
  "ance",
  "ence",
  "ant",
  "ent",
  "ive",
  "ively",
  "able",
  "ible",
  "al",
  "ally",
  "ful",
  "fully",
  "less",
  "ous",
  "ize",
  "izes",
  "ized",
  "izing",
  "ise",
  "ises",
  "ised",
  "ising",
  "en",
  "ens",
  "ened",
  "ening",
];

/**
 * Checks whether an answer form matches one of the allowed base words
 * (exact match, irregular verb inflection, or valid English morphological/derivational inflection).
 */
export function resolveAnswerToTargetWord(
  answer: string,
  targetWords: string[]
): string | null {
  const normAns = normalizeTargetToken(answer);
  if (!normAns) return null;

  // 1. Exact match first
  for (const target of targetWords) {
    if (normalizeTargetToken(target) === normAns) {
      return target;
    }
  }

  // 2. Irregular verb & inflection/derivation match
  for (const target of targetWords) {
    const base = normalizeTargetToken(target);
    if (!base) continue;

    if (base.includes(" ")) {
      const parts = base.split(" ");
      if (parts.length > 1) {
        const firstWordInflected = new RegExp(
          `^${escapeRegExp(parts[0])}(?:s|es|ed|d|ing)?\\s+${parts.slice(1).map(escapeRegExp).join("\\s+")}$`,
          "i"
        );
        if (firstWordInflected.test(normAns)) return target;
      }
      continue;
    }

    const candidates = new Set<string>([base]);
    for (const irr of IRREGULAR_FORMS_BY_BASE[base] ?? []) {
      candidates.add(irr);
    }

    for (const suffix of DERIVATION_SUFFIXES) {
      candidates.add(`${base}${suffix}`);
    }

    if (base.endsWith("e")) {
      const stem = base.slice(0, -1);
      for (const suffix of DERIVATION_SUFFIXES) {
        candidates.add(`${stem}${suffix}`);
      }
    }
    if (base.endsWith("ate") && base.length > 4) {
      const stem = base.slice(0, -3);
      for (const suffix of [
        "ation",
        "ations",
        "ion",
        "ions",
        "ative",
        "atively",
        "ator",
        "ators",
        "able",
        "ory",
      ]) {
        candidates.add(`${stem}${suffix}`);
      }
    }
    if (base.endsWith("yze") || base.endsWith("yse")) {
      const root = base.slice(0, -3);
      candidates.add(`${root}ysis`);
      candidates.add(`${root}ytic`);
      candidates.add(`${root}ytical`);
      candidates.add(`${root}ytically`);
    }
    if (base.endsWith("y") && base.length > 2) {
      const stem = base.slice(0, -1);
      for (const suffix of [
        "ies",
        "ied",
        "ier",
        "iest",
        "ily",
        "iness",
        "ication",
        "ications",
      ]) {
        candidates.add(`${stem}${suffix}`);
      }
    }
    if (base.endsWith("ic")) {
      candidates.add(`${base}ally`);
      candidates.add(`${base}al`);
    }
    if (base.length >= 3) {
      const lastChar = base[base.length - 1];
      if (!/[aeiouwxy]/.test(lastChar)) {
        candidates.add(`${base}${lastChar}ed`);
        candidates.add(`${base}${lastChar}ing`);
        candidates.add(`${base}${lastChar}er`);
        candidates.add(`${base}${lastChar}est`);
      }
    }

    if (candidates.has(normAns)) {
      return target;
    }
  }

  return null;
}

/**
 * Checks whether a matching definition leaks the target word or an obvious inflected form.
 */
export function definitionContainsTargetWord(definition: string, targetWord: string): boolean {
  const normDef = definition.toLowerCase();
  const base = normalizeTargetToken(targetWord);
  if (!base) return false;

  // Exact word/phrase boundary check
  const exactRegex = new RegExp(`\\b${escapeRegExp(base)}\\b`, "i");
  if (exactRegex.test(normDef)) return true;

  // Inflection leak check for single words
  if (!base.includes(" ") && base.length >= 4) {
    const stem = base.endsWith("e") || base.endsWith("y") ? base.slice(0, -1) : base;
    if (stem.length >= 4) {
      const inflectionRegex = new RegExp(
        `\\b${escapeRegExp(stem)}(?:s|es|ed|ing|er|est|ly|ies|ied)?\\b`,
        "i"
      );
      if (inflectionRegex.test(normDef)) return true;
    }
  }

  return false;
}

export function matchesTarget(answer: string, target: string) {
  const tokens = (s: string) => normalizeTargetToken(s).replaceAll("’", "'").split(" ");
  const actual = tokens(answer);
  const expected = tokens(target);
  return expected.length === actual.length && expected.every((word, i) => {
    if (/^(one|someone|somebody|sb)'s$/.test(word))
      return /^(my|your|his|her|its|our|their)$/.test(actual[i]) || word === actual[i];
    if (/^(someone|somebody|sb)$/.test(word) && /^(me|you|him|her|us|them)$/.test(actual[i])) return true;
    return Boolean(resolveAnswerToTargetWord(actual[i], [word]));
  });
}
