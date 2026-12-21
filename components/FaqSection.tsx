export type FaqItem = { question: string; answer: string };

/**
 * A visible list of questions and answers, plus matching FAQPage structured data.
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
    <section aria-labelledby={id} className={`mx-auto w-full max-w-3xl rounded-[2rem] border border-teal-100 bg-white/90 p-6 text-left shadow-sm sm:p-8 ${className}`}>
      <h2 id={id} className="text-center text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">{title}</h2>
      <dl className="mt-6 divide-y divide-teal-50">
        {items.map((item) => (
          <div key={item.question} className="py-4 first:pt-0 last:pb-0">
            <dt className="font-semibold text-slate-950">{item.question}</dt>
            <dd className="mt-1.5 text-sm leading-6 text-slate-600">{item.answer}</dd>
          </div>
        ))}
      </dl>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
    </section>
  );
}
