export type ChatMessage = { id: string; role: "tutor" | "me"; text: string };

export const WELCOME: ChatMessage[] = [
  {
    id: "w1",
    role: "tutor",
    text: "Hej David! Put a page under the camera and press **Connect desk**. I can check steps like $\\det(A - \\lambda I) = 0$, or look at code:\n\n```java\ninterface Shape { double area(); }\n```",
  },
];

export type AnswerMode = "socratic" | "steps" | "solution";
export type Lang = "en" | "sv";
export type SetupMode = "tilted" | "mirror" | "hold";

let counter = 0;
export const newId = () => `m${Date.now()}-${counter++}`;

export function placeholderReply(action: string, lang: Lang, hint: number): string {
  const sv = lang === "sv";
  switch (action) {
    case "check":
      return sv
        ? "*(Platshållare)* Jag skulle granska din lösning här. Exempel: $$\\int_0^1 x^2\\,dx = \\tfrac{1}{3}$$"
        : "*(Placeholder)* I'd review your written steps here. Example: $$\\int_0^1 x^2\\,dx = \\tfrac{1}{3}$$";
    case "hint":
      return sv
        ? `*(Platshållare)* Ledtråd nivå ${hint}: vad händer om du sätter $\\lambda = 2$?`
        : `*(Placeholder)* Level ${hint} hint: what happens if you try $\\lambda = 2$?`;
    case "explain":
      return sv
        ? "*(Platshållare)* Här förklarar jag stycket som syns under kameran."
        : "*(Placeholder)* I'd explain the passage under the camera here.";
    case "cards":
      return sv
        ? "*(Platshållare)* 3 repetitionskort skulle skapas från den här sidan."
        : "*(Placeholder)* 3 review cards would be made from this page.";
    default:
      return sv ? "*(Platshållare)* Svar kommer här." : "*(Placeholder)* My answer would go here.";
  }
}
