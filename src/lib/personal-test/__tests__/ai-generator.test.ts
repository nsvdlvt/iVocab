import { describe, it, expect } from "vitest";
import {
  generatePersonalTestWithAI,
  normalizeClozePassagePlaceholders,
  type AiTextCompleter,
} from "../ai-generator";
import { validateVocabeeTestJson } from "../vocabee-test-validator";
import { AIValidationError } from "@/lib/ai/errors";
import type { DeduplicatedTargetWord } from "../vocabulary-selection";

import { gradeVocabeeTest, getQuestionKey } from "../vocabee-test-grader";
import { LexicoGrammarItemSchema, LexicoGrammarExerciseSchema } from "../vocabee-test-schema";
import { matchesTarget } from "../word-forms";

import { lexicoResponse, buildValidSetJson } from "./generation-fixtures";

function makeTargets(words: string[]): DeduplicatedTargetWord[] {
  return words.map((w, idx) => ({
    normalizedWord: w.toLowerCase(),
    word: w,
    meaning: `nghĩa của ${w}`,
    alternativeMeanings: [],
    ipa: null,
    partOfSpeech: "verb",
    example: null,
    exampleTranslation: null,
    synonyms: [],
    note: null,
    difficulty: "medium",
    sourceVocabularyIds: [`v-${idx + 1}`],
    sourceSetIds: ["set-1"],
    sourceSetTitles: ["Academic"],
  }));
}

describe("Personal Test: AI Generation, Cloze Normalization & Repair Pipeline", () => {
  it("normalizes common LLM cloze placeholder variants into ___(N)___", () => {
    expect(
      normalizeClozePassagePlaceholders(
        "Teams aim to (1) risks and (2) safety.",
        [1, 2]
      )
    ).toBe("Teams aim to ___(1)___ risks and ___(2)___ safety.");

    expect(
      normalizeClozePassagePlaceholders(
        "Teams aim to ___ (1) ___ risks and ___2___ safety.",
        [1, 2]
      )
    ).toBe("Teams aim to ___(1)___ risks and ___(2)___ safety.");

    expect(
      normalizeClozePassagePlaceholders(
        "Teams aim to [1] risks and **(2)** safety.",
        [1, 2]
      )
    ).toBe("Teams aim to ___(1)___ risks and ___(2)___ safety.");

    expect(
      normalizeClozePassagePlaceholders(
        "Teams aim to ______ risks and ___ safety.",
        [1, 2]
      )
    ).toBe("Teams aim to ___(1)___ risks and ___(2)___ safety.");
  });

  it("generates a valid single-set test via parallel Part A + Part B calls and strips extra keys", async () => {
    const targets = makeTargets(["mitigate", "bolster", "scrutinize"]);
    const fullSet = buildValidSetJson(1, ["mitigate", "bolster", "scrutinize"]);

    const completer: AiTextCompleter = async (prompt) => {
      if (prompt.startsWith("LEXICO_")) return lexicoResponse(prompt);
      if (prompt.includes("Part A")) {
        return JSON.stringify({
          label: fullSet.label,
          matching: fullSet.exercises[0],
          description: "Unsupported key that should be stripped",
        });
      }
      return JSON.stringify({
        sentence_completion: fullSet.exercises[1],
        cloze_test: fullSet.exercises[3],
      });
    };

    const test = await generatePersonalTestWithAI({
      title: "Academic Practice",
      targetWords: targets,
      completer,
    });

    expect(test.schema).toBe("vocabee-test-v2");
    expect(test.title).toBe("Academic Practice");
    expect(test.total_words).toBe(3);
    expect(test.total_sets).toBe(1);
    expect(test.sets[0].exercises.map((e) => e.type)).toEqual([
      "matching",
      "sentence_completion",
      "lexico_grammar",
      "cloze_test",
    ]);
    expect(validateVocabeeTestJson(test).valid).toBe(true);
  });

  it("distributes 18 words into 2 sets and generates each set cleanly", async () => {
    const words = Array.from({ length: 18 }, (_, i) => `term${i + 1}`);
    const targets = makeTargets(words);

    const completer: AiTextCompleter = async (prompt) => {
      if (prompt.startsWith("LEXICO_")) return lexicoResponse(prompt);
      const wordsInPrompt = words.filter((w) => prompt.includes(`"${w}"`));
      const setObj = buildValidSetJson(1, wordsInPrompt);
      if (prompt.includes("Part A")) {
        return JSON.stringify({
          label: "Set",
          matching: setObj.exercises[0],
        });
      }
      return JSON.stringify({
        sentence_completion: setObj.exercises[1],
        cloze_test: setObj.exercises[3],
      });
    };

    const test = await generatePersonalTestWithAI({
      title: "18 Word Test",
      targetWords: targets,
      completer,
    });

    expect(test.total_words).toBe(18);
    expect(test.total_sets).toBe(2);
    expect(test.sets[0].words).toHaveLength(9);
    expect(test.sets[1].words).toHaveLength(9);
    expect(validateVocabeeTestJson(test).valid).toBe(true);
  });

  it("triggers targeted repair on only the failing part when definition leaks target word or cloze blanks mismatch", async () => {
    const targets = makeTargets(["mitigate", "bolster"]);
    let partACalls = 0;
    let partBCalls = 0;

    const valid = buildValidSetJson(1, ["mitigate", "bolster"]);

    const completer: AiTextCompleter = async (prompt) => {
      if (prompt.startsWith("LEXICO_")) return lexicoResponse(prompt);
      if (prompt.includes("Part A")) {
        partACalls += 1;
        if (partACalls === 1) {
          const brokenMatching = JSON.parse(JSON.stringify(valid.exercises[0]));
          brokenMatching.items[0].definition = "To mitigate something bad";
          return JSON.stringify({
            label: "Academic",
            matching: brokenMatching,
          });
        }
        expect(prompt).toContain("VALIDATION ERRORS TO FIX");
        return JSON.stringify({
          label: "Academic",
          matching: valid.exercises[0],
        });
      }

      if (prompt.includes("Generate Sentence Completion")) {
        return JSON.stringify({ sentence_completion: valid.exercises[1] });
      }
      partBCalls += 1;
      if (partBCalls === 1) {
        const brokenCloze = JSON.parse(JSON.stringify(valid.exercises[3]));
        brokenCloze.passage = "Teams will ___(1)___ the damage today.";
        return JSON.stringify({
          cloze_test: brokenCloze,
        });
      }
      expect(prompt).toContain("VALIDATION ERRORS TO FIX");
      return JSON.stringify({
        cloze_test: valid.exercises[3],
      });
    };

    const test = await generatePersonalTestWithAI({
      title: "Repaired Test",
      targetWords: targets,
      completer,
    });

    expect(partACalls).toBe(2);
    expect(partBCalls).toBe(2);
    expect(validateVocabeeTestJson(test).valid).toBe(true);
  });

  it("rejects fabricated target vocabulary even after retries", async () => {
    const targets = makeTargets(["mitigate", "bolster"]);
    const valid = buildValidSetJson(1, ["mitigate", "bolster"]);
    const fabricatedSentence = JSON.parse(JSON.stringify(valid.exercises[1]));
    fabricatedSentence.items[0].answer = "inventedword";

    const completer: AiTextCompleter = async (prompt) => {
      if (prompt.startsWith("LEXICO_")) return lexicoResponse(prompt);
      if (prompt.includes("Part A")) {
        return JSON.stringify({
          label: "Academic",
          matching: valid.exercises[0],
        });
      }
      return JSON.stringify({
        sentence_completion: fabricatedSentence,
        cloze_test: valid.exercises[3],
      });
    };

    await expect(
      generatePersonalTestWithAI({
        title: "Invalid Test",
        targetWords: targets,
        completer,
      })
    ).rejects.toBeInstanceOf(AIValidationError);
  });

  it("rejects unsupported fields in strict VocabeeTestSchema validation", () => {
    const valid = buildValidSetJson(1, ["mitigate", "bolster"]);
    const raw = {
      schema: "vocabee-test-v1",
      title: "Strict Check",
      total_words: 2,
      total_sets: 1,
      sets: [
        {
          ...valid,
          exercises: [
            {
              type: "matching",
              items: [
                {
                  id: 1,
                  word: "mitigate",
                  definition: "To make less severe",
                  explanation: "Giảm nhẹ",
                  hint: "Unsupported field",
                },
              ],
            },
            ...valid.exercises.slice(1),
          ],
        },
      ],
    };

    const res = validateVocabeeTestJson(raw);
    expect(res.valid).toBe(false);
  });
});

describe("Lexico-Grammar v2", () => {
  it.each([5, 15, 45, 100])("covers all %i records, grades by stable ID after shuffling", async count => {
    const targets = makeTargets(Array.from({length: count}, (_, i) => "term" + String(i).padStart(3, "0")));
    const test = await generatePersonalTestWithAI({
      title: "Batch", targetWords: targets,
      completer: async prompt => {
        if (prompt.startsWith("LEXICO_")) return lexicoResponse(prompt);
        const words = targets.filter(t => prompt.includes(JSON.stringify(t.word))).map(t => t.word);
        const { exercises } = buildValidSetJson(1, words);
        return JSON.stringify({ matching: exercises[0], sentence_completion: exercises[1], cloze_test: exercises[3] });
      },
    });
    const answers: Record<string, string> = {};
    const ids = test.sets.flatMap((set, i) => {
      const ex = set.exercises[2];
      if (ex.type !== "lexico_grammar") throw Error("wrong type");
      return ex.items.flatMap(q => {
        expect(q.options).toHaveLength(4);
        expect(q.options.find(o => o.id === q.correct_option_id)?.text).toBe(q.target_word);
        answers[getQuestionKey(i, 2, ex.type, q.id)] = q.correct_option_id;
        return q.sourceVocabularyIds;
      });
    });
    expect(ids.sort()).toEqual(targets.flatMap(t => t.sourceVocabularyIds).sort());
    const result = gradeVocabeeTest(test, answers);
    expect(result.correctAnswers).toBe(count);
    expect(result.exerciseSummaries[2].score).toBe(100);
    expect(result.score).toBe(Math.round(count * 1000 / result.totalQuestions) / 10);
    expect(validateVocabeeTestJson({...test, schema: "vocabee-test-v1"}).valid).toBe(false);
  });

  it("regenerates only the ambiguous question", async () => {
    const words = ["scrutinize","mitigate","faff around"];
    const { exercises } = buildValidSetJson(1, words);
    const batches: number[][] = [];
    await generatePersonalTestWithAI({
      title: "Repair", targetWords: makeTargets(words),
      completer: async prompt => {
        if (prompt.startsWith("LEXICO_WRITE")) batches.push(JSON.parse(prompt.split("\n").at(-1)!).map((q: {id:number}) => q.id));
        if (prompt.startsWith("LEXICO_")) return lexicoResponse(prompt, batches.length === 1);
        return JSON.stringify({ matching: exercises[0], sentence_completion: exercises[1], cloze_test: exercises[3] });
      },
    });
    expect(batches).toEqual([[1,2,3], [2]]);
  });

  it("checks possessive, irregular and inflected forms without dropping particles", () => {
    expect(matchesTarget("hedged their bets", "hedge one's bets")).toBe(true);
    expect(matchesTarget("faffing around", "faff around")).toBe(true);
    expect(matchesTarget("taken aback", "take aback")).toBe(true);
    expect(matchesTarget("scrutinized", "scrutinize")).toBe(true);
    expect(matchesTarget("taking off", "take over")).toBe(false);
  });
});

describe("v2 malformed generated content", () => {
  const item = LexicoGrammarItemSchema.parse({
    ...JSON.parse(lexicoResponse('LEXICO_WRITE\n[{"id":1,"word":"scrutinize"}]')).items[0],
    target_word: "scrutinize", sourceVocabularyIds: ["record-1"],
  });

  it("rejects missing or repeated blanks, incorrect keys, and incomplete feedback", () => {
    for (const patch of [
      {sentence: "No gap."}, {sentence: "Two ___ and ___."}, {sentence: "Four ____."},
      {correct_option_id: "B"}, {correct_option_id: "E"}, {sourceVocabularyIds: []},
      {translation: " "}, {explanation: ""}, {grammar: {...item.grammar, structure:""}},
      {options: item.options.slice(0,3)},
    ]) expect(LexicoGrammarItemSchema.safeParse({...item, ...patch}).success).toBe(false);
  });

  it("rejects duplicate options, missing meanings or absent explanations", () => {
    for (const patch of [{id:"A"}, {text:" SCRUTINIZE "}, {meaning:""}, {explanation:" "}]) {
      const options = item.options.map((o, i) => i === 1 ? {...o, ...patch} : o);
      expect(LexicoGrammarItemSchema.safeParse({...item, options}).success).toBe(false);
    }
  });

  it("rejects two questions for one target", () => {
    const second = {...item, id:2, sentence:"They had to ___ the results."};
    expect(LexicoGrammarExerciseSchema.safeParse({type:"lexico_grammar",items:[item, second]}).success).toBe(false);
  });
});

describe("resuming interrupted generation", () => {
  const words = ["scrutinize", "mitigate", "put off"];
  const { exercises } = buildValidSetJson(1, words);

  it.each(["same", "different user", "changed meaning"])("resumes only matching inputs (%s)", async scenario => {
    const targetWords = makeTargets(words);
    const retryOwner = "owner-" + scenario;
    const prompts: string[] = [];
    let ambiguous = true;
    const completer: AiTextCompleter = async prompt => {
      prompts.push(prompt);
      if (prompt.startsWith("LEXICO_")) return lexicoResponse(prompt, ambiguous);
      return JSON.stringify({ matching: exercises[0], sentence_completion: exercises[1], cloze_test: exercises[3] });
    };
    const options = { title: "Resume", targetWords, completer, retryOwner };
    await expect(generatePersonalTestWithAI(options)).rejects.toThrow(/mitigate/);
    prompts.length = 0;
    ambiguous = false;
    if (scenario === "different user") options.retryOwner = "other";
    if (scenario === "changed meaning") targetWords[1].meaning = "làm dịu";
    const result = await generatePersonalTestWithAI(options);
    expect(validateVocabeeTestJson(result).valid).toBe(true);
    const writes = prompts.filter(p => p.startsWith("LEXICO_WRITE"));
    expect(writes).toHaveLength(1);
    const ids = JSON.parse(writes[0].split("\n").at(-1)!).map((q: {id:number}) => q.id);
    expect(ids).toEqual(scenario === "same" ? [2] : [1,2,3]);
    expect(prompts.length).toBe(scenario === "same" ? 2 : 5);
    prompts.length = 0;
    await generatePersonalTestWithAI(options);
    expect(prompts).toHaveLength(5);
  });
});

it("splits truncated batches and retries only malformed reviews", async () => {
  const words = ["scrutinize","mitigate","put off","faff around"];
  const { exercises } = buildValidSetJson(1, words);
  const writes: number[][] = [];
  let firstReview = true;
  const result = await generatePersonalTestWithAI({
    title: "Partial responses", targetWords: makeTargets(words),
    completer: async prompt => {
      if (prompt.startsWith("LEXICO_WRITE")) {
        const ids = JSON.parse(prompt.split("\n").at(-1)!).map((q: {id:number}) => q.id);
        writes.push(ids);
        return ids.length > 2 ? '{"items":[' : lexicoResponse(prompt);
      }
      if (prompt.startsWith("LEXICO_REVIEW")) {
        const response = JSON.parse(lexicoResponse(prompt));
        if (firstReview) response.reviews[1] = { id: 2 };
        firstReview = false;
        return JSON.stringify(response);
      }
      return JSON.stringify({ matching: exercises[0], sentence_completion: exercises[1], cloze_test: exercises[3] });
    },
  });
  expect(writes).toEqual([[1,2,3,4], [1,2], [2], [3,4]]);
  expect(validateVocabeeTestJson(result).valid).toBe(true);
});
