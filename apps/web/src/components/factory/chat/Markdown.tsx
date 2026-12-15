// The agent's replies as markdown (assistant-ui's streaming markdown primitive), with
// code blocks highlighted by shiki once it has loaded. Typography lives in style.css (.chat-md).
import { memo, useDeferredValue, useEffect, useMemo, useState, type FC } from "react";
import {
  MarkdownTextPrimitive,
  memoizeMarkdownComponents,
  useIsMarkdownCodeBlock,
  type CodeHeaderProps,
  type SyntaxHighlighterProps,
} from "@assistant-ui/react-markdown";
import remarkGfm from "remark-gfm";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import { cn } from "@/ui/utils";
import { highlight, highlighterReady, langOf, loadHighlighter } from "./highlight";

export function useCopy(ms = 1600) {
  const [copied, setCopied] = useState(false);
  return {
    copied,
    copy: (text: string) => {
      void navigator.clipboard?.writeText(text).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), ms);
      }, () => {});
    },
  };
}

const LABEL: Record<string, string> = { javascript: "js", typescript: "ts", bash: "sh" };

const CodeHeader: FC<CodeHeaderProps> = ({ language, code }) => {
  const { copied, copy } = useCopy();
  const name = langOf(language);
  return (
    <div className="chat-code-header">
      <span>{(name && LABEL[name]) || name || language || "text"}</span>
      <button type="button" onClick={() => copy(code)} aria-label={copied ? "Copied" : "Copy code"} className="chat-code-copy">
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
};

/** Re-renders once shiki is ready, so a block streamed before it loaded gets its colours. */
function useHighlighter(lang: string | undefined) {
  const [ready, setReady] = useState(highlighterReady);
  useEffect(() => {
    if (ready || !langOf(lang)) return;
    let live = true;
    void loadHighlighter().then(() => live && setReady(true), (e) => console.warn("[chat] shiki did not load", e));
    return () => { live = false; };
  }, [ready, lang]);
  return ready;
}

// Its own <pre>, not the one it is handed: that one is memoized on the markdown node and
// would keep the uncoloured children once shiki arrives.
const SyntaxHighlighter: FC<SyntaxHighlighterProps> = ({ language, code }) => {
  const ready = useHighlighter(language);
  // While a block streams, highlighting can lag a frame behind the text.
  const deferred = useDeferredValue(code);
  const html = useMemo(() => (ready ? highlight(deferred.replace(/\n$/, ""), language) : null), [ready, deferred, language]);
  return (
    <pre className="chat-pre shiki">
      {html !== null ? <code className={`language-${language}`} dangerouslySetInnerHTML={{ __html: html }} /> : <code className={`language-${language}`}>{code}</code>}
    </pre>
  );
};

const components = memoizeMarkdownComponents({
  // oxlint-disable-next-line jsx-a11y/anchor-has-content -- the content comes in props.children
  a: ({ className, ...props }) => <a className={className} target="_blank" rel="noreferrer" {...props} />,
  table: ({ className, ...props }) => (
    <div className="chat-table">
      <table className={className} {...props} />
    </div>
  ),
  pre: ({ className, ...props }) => <pre className={cn("chat-pre", className)} {...props} />,
  code: function Code({ className, ...props }) {
    const block = useIsMarkdownCodeBlock();
    return <code className={cn(!block && "chat-inline-code", className)} {...props} />;
  },
  CodeHeader,
  SyntaxHighlighter,
});

export const MarkdownText = memo(function MarkdownText() {
  return <MarkdownTextPrimitive remarkPlugins={[remarkGfm]} className="chat-md" components={components} />;
});
