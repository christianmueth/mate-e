export type FaqItem = { question: string; answer: string };

/**
 * Questions that open and close to show their answers (native <details>, so it works without
 * JavaScript and the answers stay in the HTML for search engines), plus matching FAQPage structured data.
 * The answers are plain text so the structured data says exactly what the page shows.
 */
export default function FaqSection({ id, title, items, className = "" }: { id: string; title: string; items: FaqItem[]; className?: string }) {
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };

  return (
    <section aria-labelledby={id} className={`mx-auto w-full max-w-3xl ai-card rounded-[2rem] border border-teal-100 bg-white p-6 text-left shadow-sm sm:p-8 ${className}`}>
      <h2 id={id} className="text-center text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">{title}</h2>
      <div className="mt-6 divide-y divide-teal-100">
        {items.map((item) => (
          <details key={item.question} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl py-4 font-semibold text-slate-950 transition-[padding,color,background-color] duration-200 hover:bg-teal-50/70 hover:px-3 hover:text-teal-800 group-open:text-teal-800 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 [&::-webkit-details-marker]:hidden">
              <h3 className="min-w-0 text-base font-semibold">{item.question}</h3>
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0 text-teal-600 transition-transform group-open:rotate-180 motion-reduce:transition-none">
                <path d="m5 7.5 5 5 5-5" />
              </svg>
            </summary>
            <p className="ai-rise pb-5 pr-9 text-sm leading-6 text-slate-600">{item.answer}</p>
          </details>
        ))}
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
    </section>
  );
}
