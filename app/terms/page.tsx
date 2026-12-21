import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LEGAL_CONTACT } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Terms of Service - Mate-E",
  description: "The terms for using Mate-E, the AI assistant for work: your content, AI-generated output, connected accounts, plans, payment and cancellation.",
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <section>
        <p>
          These terms govern your use of Mate-E at mate-e.com (the &ldquo;Service&rdquo;). By creating an account or using the
          Service, you agree to them. If you do not agree, do not use the Service.
        </p>
      </section>

      <section>
        <h2>Who can use Mate-E</h2>
        <p>
          You must be at least 18 years old. You are responsible for your account, for keeping your sign-in secure, and for everything
          done under your account. Tell us right away if you think your account has been compromised.
        </p>
      </section>

      <section>
        <h2>Your content</h2>
        <p>
          You own what you put into Mate-E: tasks, notes, files, calendar data and conversations. You give us permission to store, process
          and transmit it only as needed to run the Service for you, including sending it to the service providers listed in our{" "}
          <Link href="/privacy">Privacy Policy</Link>. You can export or delete your data at any time from the{" "}
          <Link href="/account">Your data</Link> page.
        </p>
      </section>

      <section>
        <h2>Connected accounts</h2>
        <p>
          If you connect a third-party account such as Google Calendar, you authorize Mate-E to access that account&rsquo;s data within the
          permissions you approve, and only to provide the Service. Your use of those services remains subject to their own terms. You can
          disconnect at any time.
        </p>
      </section>

      <section>
        <h2>AI-generated output</h2>
        <p>
          Mate-E uses AI to suggest plans, schedules, drafts and answers. AI output can be incomplete or wrong. Review it before you rely
          on it, especially for deadlines, commitments to other people, and legal, medical or financial matters. Changes the assistant
          makes can be reviewed and undone in the app. You are responsible for what you send or do based on its suggestions.
        </p>
      </section>

      <section>
        <h2>Acceptable use</h2>
        <p>Do not use the Service to:</p>
        <ul>
          <li>break the law or infringe anyone&rsquo;s rights;</li>
          <li>upload malware, or try to access accounts, systems or data that are not yours;</li>
          <li>harass, threaten or spam others, including through emails sent from or drafted by Mate-E;</li>
          <li>overload, scrape or reverse-engineer the Service, or get around usage limits;</li>
          <li>resell the Service or use it to build a competing product.</li>
        </ul>
        <p>We may suspend or close accounts that break these rules.</p>
      </section>

      <section>
        <h2>Plans and payment</h2>
        <p>
          Mate-E has a free plan with usage limits and a paid Premium subscription. Premium is billed in advance through Stripe and renews
          automatically each billing period until you cancel. You can cancel at any time from the <Link href="/billing">billing page</Link>.
          Cancellation takes effect at the end of the current period, and you keep Premium until then. A free trial started
          without a card ends by itself and is not charged. Except where the law requires otherwise, payments are not refundable. We may change prices with at least 30 days&rsquo; notice; a change applies from your next
          billing period after the notice.
        </p>
      </section>

      <section>
        <h2>Changes and availability</h2>
        <p>
          We are continually improving Mate-E and may add, change or remove features. We aim to keep the Service available but do not
          guarantee it will be uninterrupted or error-free.
        </p>
      </section>

      <section>
        <h2>Ending your use</h2>
        <p>
          You can stop using Mate-E and delete your account at any time. We may suspend or end your access if you break these terms, or
          if we stop offering the Service, in which case we will give you reasonable notice and a chance to export your data where we can.
        </p>
      </section>

      <section>
        <h2>Disclaimers</h2>
        <p>
          The Service is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without warranties of any kind, express or implied,
          including warranties of merchantability, fitness for a particular purpose and non-infringement, to the extent the law allows.
        </p>
      </section>

      <section>
        <h2>Limitation of liability</h2>
        <p>
          To the extent the law allows, Mate-E is not liable for indirect, incidental, special, consequential or punitive damages, or for
          lost profits, data, or missed deadlines or appointments. Our total liability for any claim relating to the Service is limited
          to the greater of the amount you paid us in the 12 months before the claim and US $50.
        </p>
      </section>

      <section>
        <h2>Changes to these terms</h2>
        <p>
          We may update these terms. We will change the effective date above and, for significant changes, notify you by email or in the
          app before they take effect. Continuing to use the Service after that means you accept the updated terms.
        </p>
      </section>

      <section>
        <h2>Contact</h2>
        <p>
          Questions about these terms: <a href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a>
        </p>
      </section>
    </LegalPage>
  );
}
