import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ExternalLink } from "lucide-react";

export function safeLink(href: string | undefined) {
  return href && /^(https:\/\/|mailto:)/i.test(href) ? href : undefined;
}
export function IncidentMarkdown({ children }: { children: string }) {
  return (
    <div className="flex flex-col gap-3 break-words text-body [&_pre]:overflow-x-auto [&_pre]:rounded-sm [&_pre]:bg-background [&_pre]:p-3 [&_code]:font-mono [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:border-rule [&_td]:p-2 [&_th]:border [&_th]:border-rule [&_th]:p-2">
      <Markdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => safeLink(url) ?? ""}
        components={{
          img: () => null,
          a: ({ href, children }) =>
            safeLink(href) ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue underline"
              >
                {children}
                <ExternalLink className="size-3" aria-hidden />
              </a>
            ) : (
              <span>{children}</span>
            ),
          h1: ({ children }) => <h3 className="text-lead font-bold">{children}</h3>,
          h2: ({ children }) => <h3 className="text-lead font-bold">{children}</h3>,
          h3: ({ children }) => <h4 className="font-bold">{children}</h4>,
          h4: ({ children }) => <h5 className="font-bold">{children}</h5>,
          h5: ({ children }) => <h6 className="font-bold">{children}</h6>,
        }}
      >
        {children}
      </Markdown>
    </div>
  );
}
