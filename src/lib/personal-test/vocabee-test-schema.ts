import { matchesTarget, normalizeTargetToken } from "./word-forms";
import { z } from "zod";

export const MatchingItemSchema = z
  .object({
    id: z.number().int({ message: "ID phải là số nguyên" }),
    word: z.string().trim().min(1, { message: "Từ vựng không được để trống" }),
    definition: z.string().trim().min(1, { message: "Định nghĩa không được để trống" }),
    explanation: z.string().trim().min(1, { message: "Giải thích không được để trống" }),
  })
  .strict();

export const MatchingExerciseSchema = z
  .object({
    type: z.literal("matching"),
    items: z
      .array(MatchingItemSchema)
      .min(1, { message: "Bài tập Matching phải có ít nhất 1 câu hỏi" }),
  })
  .strict();

export const SentenceCompletionItemSchema = z
  .object({
    id: z.number().int({ message: "ID phải là số nguyên" }),
    sentence: z.string().trim().min(1, { message: "Câu hỏi không được để trống" }),
    answer: z.string().trim().min(1, { message: "Đáp án không được để trống" }),
    explanation: z.string().trim().min(1, { message: "Giải thích không được để trống" }),
  })
  .strict();

export const SentenceCompletionExerciseSchema = z
  .object({
    type: z.literal("sentence_completion"),
    word_bank: z
      .array(z.string().trim().min(1, { message: "Từ trong word bank không được để trống" }))
      .min(1, { message: "Word bank phải có ít nhất 1 từ" }),
    items: z
      .array(SentenceCompletionItemSchema)
      .min(1, { message: "Bài tập điền từ phải có ít nhất 1 câu hỏi" }),
  })
  .strict();

export const SynonymsMatchingItemSchema = z
  .object({
    id: z.number().int({ message: "ID phải là số nguyên" }),
    word: z.string().trim().min(1, { message: "Từ vựng không được để trống" }),
    synonyms: z
      .array(z.string().trim().min(1, { message: "Từ đồng nghĩa không được để trống" }))
      .min(1, { message: "Phải có ít nhất 1 từ đồng nghĩa" })
      .max(2, { message: "Chỉ được chứa tối đa 2 từ đồng nghĩa" }),
    explanation: z.string().trim().min(1, { message: "Giải thích không được để trống" }),
  })
  .strict();

export const SynonymsMatchingExerciseSchema = z
  .object({
    type: z.literal("synonyms_matching"),
    items: z
      .array(SynonymsMatchingItemSchema)
      .min(1, { message: "Bài tập từ đồng nghĩa phải có ít nhất 1 câu hỏi" }),
  })
  .strict();

export const ClozeTestAnswerSchema = z
  .object({
    id: z.number().int({ message: "ID phải là số nguyên" }),
    answer: z.string().trim().min(1, { message: "Đáp án không được để trống" }),
    explanation: z.string().trim().min(1, { message: "Giải thích không được để trống" }),
  })
  .strict();

export const ClozeTestExerciseSchema = z
  .object({
    type: z.literal("cloze_test"),
    word_bank: z
      .array(z.string().trim().min(1, { message: "Từ trong word bank không được để trống" }))
      .min(1, { message: "Word bank phải có ít nhất 1 từ" }),
    passage: z.string().trim().min(1, { message: "Đoạn văn passage không được để trống" }),
    answers: z
      .array(ClozeTestAnswerSchema)
      .min(1, { message: "Cloze test phải có ít nhất 1 đáp án" }),
  })
  .strict();

const required = z.string().trim().min(1);
export const optionId = z.enum(["A", "B", "C", "D"]);
export const gapSentence = required.regex(/^[^_]*___[^_]*$/).refine(s => !/what does .* mean|translate into|meaning of the word/i.test(s));
export const LexicoGrammarItemSchema = z.object({
  id: z.number().int().positive(),
  sourceVocabularyIds: z.array(required).min(1),
  target_word: required,
  sentence: gapSentence,
  options: z.array(z.object({
    id: optionId, text: required, meaning: required, explanation: required,
  }).strict()).length(4),
  correct_option_id: optionId,
  translation: required,
  explanation: required,
  grammar: z.object({ name: required, structure: required, explanation: required }).strict().nullable(),
  usage_notes: z.array(required),
}).strict().refine(validLexicoKey, "Đáp án trùng, thiếu hoặc không khớp từ mục tiêu.");

export function validLexicoKey(q: {
  options: { id: string; text: string }[];
  correct_option_id: string;
  target_word: string;
}) {
  const answer = q.options.find(o => o.id === q.correct_option_id);
  return new Set(q.options.map(o => o.id)).size === 4 &&
    new Set(q.options.map(o => normalizeTargetToken(o.text.normalize("NFKC").replaceAll("’", "'")))).size === 4 &&
    !!answer && matchesTarget(answer.text, q.target_word);
}

export const LexicoGrammarExerciseSchema = z.object({
  type: z.literal("lexico_grammar"),
  items: z.array(LexicoGrammarItemSchema).min(1),
}).strict().refine(({items}) => items.every((q,i) => q.id === i + 1) &&
  new Set(items.map(q => normalizeTargetToken(q.sentence))).size === items.length &&
  new Set(items.map(q => normalizeTargetToken(q.target_word))).size === items.length,
  "Câu hỏi hoặc từ mục tiêu bị lặp, hoặc ID sai thứ tự.");

export const ExerciseSchema = z.discriminatedUnion("type", [
  MatchingExerciseSchema,
  SentenceCompletionExerciseSchema,
  LexicoGrammarExerciseSchema,
  SynonymsMatchingExerciseSchema,
  ClozeTestExerciseSchema,
]);

export const VocabeeTestSetSchema = z
  .object({
    id: z.string().trim().min(1, { message: "ID của Set không được để trống" }),
    label: z.string().trim().min(1, { message: "Tên Set không được để trống" }),
    words: z
      .array(z.string().trim().min(1, { message: "Từ vựng không được để trống" }))
      .min(1, { message: "Mỗi Set phải chứa ít nhất 1 từ vựng" }),
    exercises: z
      .array(ExerciseSchema)
      .length(4, { message: "Mỗi Set phải có đúng 4 dạng bài tập" }),
  })
  .strict();

export const VocabeeTestSchema = z
  .object({
    schema: z.enum(["vocabee-test-v1", "vocabee-test-v2"]),
    title: z.string().trim().min(1, { message: "Tiêu đề bài kiểm tra không được để trống" }),
    total_words: z
      .number()
      .int()
      .positive({ message: "Tổng số từ (total_words) phải là số nguyên dương" }),
    total_sets: z
      .number()
      .int()
      .positive({ message: "Tổng số set (total_sets) phải là số nguyên dương" }),
    sets: z
      .array(VocabeeTestSetSchema)
      .min(1, { message: "Bài kiểm tra phải có ít nhất 1 Set" }),
  })
  .strict()
  .superRefine((test, ctx) => {
    const seen = new Set<string>();
    const sentences = new Set<string>();
    const targets = new Set<string>();
    test.sets.forEach((set, i) => {
      const issue = (message: string) => ctx.addIssue({ code: "custom", path: ["sets", i, "exercises", 2], message });
      const third = set.exercises[2];
      const legacy = test.schema === "vocabee-test-v1";
      if (set.exercises.some(e => e.type === (legacy ? "lexico_grammar" : "synonyms_matching")))
        issue("Dạng bài không phù hợp phiên bản đề.");
      if (legacy) return;
      if (third?.type !== "lexico_grammar" || third.items.length !== set.words.length) {
        issue("Cần đúng một câu Lexico-Grammar cho mỗi từ.");
        return;
      }
      third.items.forEach(q => {
        const target = normalizeTargetToken(q.target_word);
        const sentence = normalizeTargetToken(q.sentence);
        if (!set.words.includes(q.target_word) || targets.has(target) || sentences.has(sentence))
          issue("Từ mục tiêu không hợp lệ hoặc câu hỏi bị lặp.");
        targets.add(target);
        sentences.add(sentence);
        for (const id of q.sourceVocabularyIds) {
          if (seen.has(id)) issue("ID từ vựng bị lặp.");
          seen.add(id);
        }
      });
    });
  });
