import { describe, expect, it } from "vitest";
import { chunkHasExercise, detectPageOffset, isAnswerKeyChunk, exerciseNumber, guessKind, isScanned, replyLanguage, splitPage } from "@/lib/materials";

describe("materials rules", () => {
  it("guesses kind from names", () => {
    expect(guessKind("Gamla tentor/tenta-2023.pdf")).toBe("old_exam");
    expect(guessKind("exam_jan.pdf")).toBe("old_exam");
    expect(guessKind("Föreläsning 3.pdf")).toBe("lecture");
    expect(guessKind("slides/F01.pdf")).toBe("lecture");
    expect(guessKind("övning 2.pdf")).toBe("exercises");
    expect(guessKind("Uppgifter/uppgift5.pdf")).toBe("exercises");
    expect(guessKind("Weiss - Data Structures.pdf")).toBe("textbook");
  });
  it("splits pages over 2000 characters", () => {
    const parts = splitPage("word ".repeat(1000));
    expect(parts.length).toBe(3);
    expect(parts.every((p) => p.length <= 2000)).toBe(true);
    expect(splitPage("short")).toEqual(["short"]);
  });
  it("detects printed page offset", () => {
    const pages = ["Cover", "Contents", ...Array.from({ length: 5 }, (_, i) => `${i + 1} Chapter text here`)];
    expect(detectPageOffset(pages)).toBe(2);
    expect(detectPageOffset(["a", "b"])).toBe(0);
  });
  it("flags scans", () => {
    expect(isScanned(["", " ", ""])).toBe(true);
    expect(isScanned(["x".repeat(500)])).toBe(false);
  });
  it("reads exercise numbers", () => {
    expect(exerciseNumber("på fråga 20.5, har jag rätt?")).toBe("20.5");
    expect(exerciseNumber("uppgift 3.12")).toBe("3.12");
    expect(exerciseNumber("is 20.5b right")).toBe("20.5");
    expect(exerciseNumber("what is this")).toBeNull();
    expect(chunkHasExercise("Problems 20.5 A block slides down", "20.5")).toBe(true);
    expect(chunkHasExercise("Uppgift 20.5: Beräkna", "20.5")).toBe(true);
    expect(chunkHasExercise("cost was 20.55 kr", "20.5")).toBe(false);
  });
  it("answers in the language of the latest message", () => {
    expect(replyLanguage("på fråga 20.5, har jag rätt?", "en")).toBe("sv");
    expect(replyLanguage("is this step right?", "sv")).toBe("en");
    expect(replyLanguage(undefined, "sv")).toBe("sv");
  });
});

describe("answer key matching", () => {
  it("finds entries in a textbook answers section", () => {
    expect(isAnswerKeyChunk("Answers to odd-numbered exercises 20.3 4.2 m/s 20.5 12 N", "20.5", "textbook")).toBe(true);
    expect(isAnswerKeyChunk("Facit kapitel 20 20.5 a) 3,2 J", "20.5", "textbook")).toBe(true);
  });
  it("ignores problem statements and near-miss numbers", () => {
    expect(isAnswerKeyChunk("Exercise 20.5 A block slides down a ramp", "20.5", "textbook")).toBe(false);
    expect(isAnswerKeyChunk("Answers to odd-numbered exercises 20.55 3 N", "20.5", "textbook")).toBe(false);
    expect(isAnswerKeyChunk("Answers to exercises 20.7 3 N", "20.5", "textbook")).toBe(false);
  });
  it("accepts solutions in exercise and exam material", () => {
    expect(isAnswerKeyChunk("Lösning 20.5: v = 3 m/s", "20.5", "exercises")).toBe(true);
    expect(isAnswerKeyChunk("Solution to 20.5 ...", "20.5", "textbook")).toBe(false);
  });
});
