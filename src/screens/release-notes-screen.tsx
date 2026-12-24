import Markdown from 'react-markdown';
import notes from '@/content/release-notes.md?raw';
import { APP_RELEASES_URL } from '@/lib/app-info';
import { openExternal } from '@/lib/links';

export function ReleaseNotesScreen() {
  return (
    <div className="h-full overflow-y-auto bg-app px-6 py-6 text-ink">
      <article className="mx-auto max-w-[680px]">
        <Markdown
          components={{
            h1: ({ children }) => (
              <h1 className="mb-1 text-2xl font-semibold tracking-tight text-ink">{children}</h1>
            ),
            h2: ({ children }) => (
              <h2 className="mt-8 mb-3 text-[14px] font-semibold text-ink">{children}</h2>
            ),
            p: ({ children }) => (
              <p className="my-2 text-[13px] leading-6 text-muted">{children}</p>
            ),
            ul: ({ children }) => <ul className="my-2 space-y-2 pl-5 text-[13px] text-muted">{children}</ul>,
            li: ({ children }) => <li className="list-disc leading-6">{children}</li>,
            a: ({ href, children }) => (
              <a
                href={href}
                onClick={(event) => {
                  if (!href) return;
                  event.preventDefault();
                  void openExternal(href);
                }}
                className="text-accent underline underline-offset-2 hover:brightness-110"
              >
                {children}
              </a>
            ),
            hr: () => <hr className="my-6 border-line" />,
            strong: ({ children }) => <strong className="font-medium text-ink">{children}</strong>,
            em: ({ children }) => <em className="text-muted">{children}</em>,
          }}
        >
          {notes}
        </Markdown>

        <div className="mt-8 border-t border-line pt-4">
          <button
            type="button"
            onClick={() => void openExternal(APP_RELEASES_URL)}
            className="text-[12px] text-muted underline underline-offset-2 hover:text-ink"
          >
            All releases on GitHub
          </button>
        </div>
      </article>
    </div>
  );
}
