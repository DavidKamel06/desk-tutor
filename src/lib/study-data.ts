import type { TutorSource } from "./tutor-types";

export type ChatMessage = {
  id: string;
  role: "tutor" | "me";
  text: string;
  sources?: TutorSource[];
  pending?: boolean;
  error?: boolean;
};

export const WELCOME: ChatMessage[] = [
  {
    id: "w1",
    role: "tutor",
    text: "Hej David! Put a page under the camera and press **Connect desk**. I can check steps like $\\det(A - \\lambda I) = 0$, or look at code:\n\n```java\ninterface Shape { double area(); }\n```",
  },
];

export type AnswerMode = "hints_only" | "solution_after_hints" | "full";
export type Lang = "en" | "sv";
export type SetupMode = "tilted" | "mirror" | "hold";

let counter = 0;
export const newId = () => `m${Date.now()}-${counter++}`;

