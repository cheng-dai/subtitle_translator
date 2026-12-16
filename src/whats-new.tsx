import { createRoot } from "react-dom/client";
import { MessageSquare } from "lucide-react";
import PageNavigation from "@/components/PageNavigation";
import { formatReleaseMonth, getCurrentRelease } from "@/data/changelog";
import { getFeedbackUrl } from "@/data/feedback";
import "./whats-new.css";

const feedbackUrl = getFeedbackUrl(chrome.runtime.getManifest().version);

const changeTypeLabels = { feature: "New", improvement: "Improved", fix: "Fixed" };

// Opened from the update note in the subtitle overlay or the Settings footer.
// Shows only the current version, laid out like short release notes: a name
// for the release, one sentence, then each change as a headline.
function WhatsNew() {
  const [release] = getCurrentRelease();
  if (!release) return null;
  return (
    <main className="mx-auto max-w-2xl px-5 pb-16 pt-10 text-neutral-900 sm:px-8">
      <header className="flex justify-end">
        <PageNavigation current="whats-new" />
      </header>

      <section className="mt-12 sm:mt-16">
        <p className="text-sm text-neutral-500">
          Version {release.version} · {formatReleaseMonth(release.date)}
        </p>
        <h1 className="mt-2 text-4xl font-medium leading-tight tracking-tight">
          {release.title ?? "What's new"}
        </h1>
        {release.intro && (
          <p className="mt-4 max-w-xl text-base leading-7 text-neutral-600">{release.intro}</p>
        )}
      </section>

      <ol className="mt-10 flex flex-col gap-7 border-t border-neutral-200 pt-8">
        {release.changes.map((change, index) => (
          <li key={index} className="grid grid-cols-[2rem_1fr] gap-x-2">
            <span className="text-lg font-medium leading-7 tabular-nums text-neutral-400">{index + 1}.</span>
            <div>
              <h2 className="text-lg font-medium leading-7">
                {change.title ?? changeTypeLabels[change.type]}
                {change.emoji && <span aria-hidden="true"> {change.emoji}</span>}
              </h2>
              <p className="mt-1 text-base leading-7 text-neutral-600">{change.description}</p>
            </div>
          </li>
        ))}
      </ol>

      <footer className="mt-10 flex border-t border-neutral-200 pt-8 flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-neutral-600">
          {release.outro ?? "Thanks for learning with Lingon."}
        </p>
        {feedbackUrl && (
          <a href={feedbackUrl} target="_blank" rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-2 self-start rounded-sm bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400">
            <MessageSquare size={16} aria-hidden="true" />Send feedback
          </a>
        )}
      </footer>
    </main>
  );
}

const container = document.getElementById("whats-new");
if (container) createRoot(container).render(<WhatsNew />);
