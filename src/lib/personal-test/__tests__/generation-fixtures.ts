export function lexicoResponse(prompt: string, ambiguous = false) {
  const batch: { id: number; word: string }[] = JSON.parse(prompt.split("\n").at(-1)!);
  if (prompt.startsWith("LEXICO_REVIEW")) return JSON.stringify({
    reviews: batch.map(({ id }) => ({ id, valid: true, reason: "", acceptable: ambiguous && id === 2 ? ["A","B"] : ["A"] })),
  });
  return JSON.stringify({ items: batch.map(({ id, word }) => ({
    id, sentence: "Only then did the panel decide to ___ case " + word.slice(-3) + " in phase " + id + ".",
    options: [word, "examine", "settle", "ignore"].map((text, i) => ({
      id: "ABCD"[i], text, meaning: "nghĩa " + text, explanation: "Lý do chọn hoặc loại " + text,
    })),
    correct_option_id: "A", translation: "Chỉ khi đó hội đồng mới quyết định.",
    explanation: "Động từ nguyên thể sau to.", usage_notes: [],
    grammar: { name: "Đảo ngữ", structure: "Only then did S V", explanation: "Đảo did lên trước chủ ngữ." },
  })) });
}

export function buildValidSetJson(setNumber: number, words: string[]) {
  return {
    id: `set-${setNumber}`,
    label: `Academic Set ${setNumber}`,
    words,
    exercises: [
      {
        type: "matching",
        items: words.map((w, idx) => ({
          id: idx + 1,
          word: w,
          definition: `To perform action number ${idx + 1} in an academic context`,
          explanation: `Giải thích chi tiết cho từ "${w}".`,
        })),
      },
      {
        type: "sentence_completion",
        word_bank: words,
        items: words.map((w, idx) => ({
          id: idx + 1,
          sentence: `Researchers plan to ___ the issue during phase ${idx + 1}.`,
          answer: w,
          explanation: `Chọn "${w}" vì phù hợp ngữ cảnh câu ${idx + 1}.`,
        })),
      },
      {
        type: "synonyms_matching",
        items: words.map((w, idx) => ({
          id: idx + 1,
          word: w,
          synonyms: [`synonymA${idx + 1}`, `synonymB${idx + 1}`],
          explanation: `Từ đồng nghĩa diễn tả sắc thái tương tự của "${w}".`,
        })),
      },
      {
        type: "cloze_test",
        word_bank: words,
        passage: words
          .map(
            (_w, idx) =>
              `In stage ${idx + 1}, teams must ___(${idx + 1})___ the plan carefully.`
          )
          .join(" "),
        answers: words.map((w, idx) => ({
          id: idx + 1,
          answer: w,
          explanation: `Vị trí (${idx + 1}) cần "${w}" để hoàn chỉnh nghĩa đoạn văn.`,
        })),
      },
    ],
  };
}
