import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";

export function TutorMarkdown({ text }: { text: string }) {
  return (
    <div className="tutor-prose">
      <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex, rehypeHighlight]}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
