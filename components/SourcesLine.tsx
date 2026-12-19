"use client";

export type WebSource = { url: string; title: string };

/** "Looked up online: …" under a draft that used web facts, so the user can check them. */
export default function SourcesLine({ sources }: { sources?: WebSource[] | null }) {
  if (!sources?.length) return null;
  return (
    <p className="mt-2 text-xs text-slate-500">
      Looked up online:{" "}
      {sources.map((source, index) => (
        <span key={source.url}>
          {index ? " · " : ""}
          <a href={source.url} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-800 hover:underline">
            {source.title || source.url}
          </a>
        </span>
      ))}
    </p>
  );
}
