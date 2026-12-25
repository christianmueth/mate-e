import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LEGAL_CONTACT } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy - Mate-E",
  description: "How Mate-E collects, uses, shares and protects your information, including data from Google.",
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <section>
        <p>
          Mate-E (&ldquo;Mate-E&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) is a personal assistant at mate-e.com that helps you plan tasks,
          schedule work around your calendar and follow through. This policy explains what information we collect, how we use and share
          it, and the choices you have.
        </p>
      </section>

      <section>
        <h2>Information we collect</h2>
        <ul>
          <li><strong>Account information:</strong> your name, email address and profile picture, and sign-in identifiers from our authentication provider (including Google, if you sign in with Google).</li>
          <li><strong>Content you create:</strong> projects, tasks, plans, notes, calendar events, scheduled instructions, follow-ups, documents, whiteboards, uploads and your conversations with the assistant. When you attach a file in the assistant, Mate-E reads it once, keeps its text with your project so the assistant and Autopilot can use it, and deletes the uploaded file.</li>
          <li><strong>Google Calendar data, if you connect it:</strong> your calendars and the events on them (titles, times, descriptions and links). See &ldquo;Google user data&rdquo; below.</li>
          <li><strong>Gmail data, if you connect it:</strong> messages with the people you are waiting on in your follow-ups, and emails you choose to send from Mate-E. Mate-E stores which email thread belongs to a follow-up and when a reply arrived, not the content of your email; a message you schedule is kept only until it is sent or you cancel it. See &ldquo;Google user data&rdquo; below.</li>
          <li><strong>Payment information:</strong> if you subscribe, our payment processor (Stripe) collects your card details. We receive only your subscription status and billing identifiers, never your full card number.</li>
          <li><strong>Usage and device information:</strong> pages and features used, emails opened or clicked, browser type, time zone, and logs and diagnostics used to keep the service working and secure.</li>
        </ul>
      </section>

      <section>
        <h2>How we use information</h2>
        <ul>
          <li>To provide Mate-E: build plans, find free time, schedule work blocks, send reminders and briefings, and answer your requests.</li>
          <li>To remember context you share, so the assistant can pick up where you left off. You can view, edit and delete these memories in the app.</li>
          <li>To authenticate you, secure accounts and prevent abuse or fraud.</li>
          <li>To process payments and manage subscriptions.</li>
          <li>To send the emails you asked for (such as daily briefings and reminders). Every briefing email has an unsubscribe link.</li>
          <li>To understand which features are used and to fix problems.</li>
        </ul>
        <p>We do not sell your personal information, and we do not use it for advertising.</p>
      </section>

      <section>
        <h2>Google user data</h2>
        <p>
          If you choose to connect Google Calendar, Mate-E asks Google for permission to see your calendars
          (<code>calendar.readonly</code>) and to view and edit events on them (<code>calendar.events</code>). We use this access only
          to provide features you can see in Mate-E and control in its calendar settings:
        </p>
        <ul>
          <li>showing the events from your primary Google calendar in Mate-E&rsquo;s calendar, and keeping them up to date;</li>
          <li>adding the events you create in Mate-E, including work blocks from your plans, to your Google Calendar;</li>
          <li>updating or deleting an event in Google Calendar when you change or delete it in Mate-E, and the other way round;</li>
          <li>finding free time and avoiding conflicts when Mate-E schedules work blocks;</li>
          <li>including your day&rsquo;s events in your briefing.</li>
        </ul>
        <p>
          Mate-E only writes to your Google Calendar to reflect what you do in Mate-E. It does not change or delete events you have not
          changed or deleted in Mate-E. You can turn off either direction of syncing at any time.
        </p>
        <p>
          If you choose to connect Gmail, Mate-E asks Google for permission to read your email (<code>gmail.readonly</code>) and to
          send email (<code>gmail.send</code>). We use this access only for your follow-ups, the people you have
          told Mate-E you are waiting on, and emails Mate-E drafted for you, and only for features you can see in Mate-E:
        </p>
        <ul>
          <li>noticing when someone you are waiting on (or someone else in that email thread) replies, and working out what the reply
            means: whether it answers you, asks you for something, says when they&rsquo;ll answer, or is an automatic out-of-office reply.
            An answer closes the follow-up (you can reopen it); a date they give moves your reminder. A reply never marks your goal done
            without you;</li>
          <li>letting you know inside Mate-E when someone you are waiting on replies: the reply on your Do page, a count in the top bar,
            and a short notice, with who replied, which goal it is about and Mate-E&rsquo;s one-line note. Mate-E does not email you
            about replies;</li>
          <li>summarizing your email thread with that person when you ask;</li>
          <li>only if you turn it on, reading your recent sent email once a day to suggest follow-ups for messages still waiting for an
            answer. Each suggestion says why it was made; you choose whether to track it, and you can tell Mate-E never to suggest a
            person again;</li>
          <li>using that thread to draft your follow-up message or reply;</li>
          <li>suggesting people as you type in a &ldquo;To&rdquo; box, from the From, To and Cc names and addresses of your recent
            email (sent in the last year, received in the last six months). Message text is not read for this, and the suggestions are
            not stored;</li>
          <li>sending an email Mate-E drafted (a follow-up or a &ldquo;Draft this&rdquo; email) from your Gmail after you review it and press Send, or at a time you chose with Send later;</li>
          <li>only if you turn it on in Autopilot settings, sending the follow-ups, replies or emails to people in your project memory that Autopilot writes, without asking each time. Each kind is off until you allow it, an email with anything left for you to fill in always waits for you, and each email sent this way is listed under &ldquo;While you were away&rdquo;.</li>
        </ul>
        <p>
          Mate-E searches only for messages to or from the email addresses and threads in your follow-ups, and, if you turned on
          suggestions, your sent email from the last 10 days; contact suggestions read only the names and addresses on recent email.
        </p>
        <p>
          It never sends an email you have not reviewed and chosen to send, unless you allowed Autopilot to send that kind of email, and it never deletes email or changes labels. It does not
          create or change Gmail drafts: &ldquo;Open draft in Gmail&rdquo; opens Gmail with the text filled in, and what you do with it there
          is up to you. A draft you save to capture briefings is kept in Mate-E until you delete it. You can cancel a scheduled email until it goes out, and Mate-E cancels a scheduled
          follow-up on its own if the person replies first.
        </p>
        <p>
          Email content you receive is read when needed and is not stored by Mate-E. We keep the thread&rsquo;s ID, when the
          reply arrived with a one-line note of what it meant (for example &ldquo;Asked for your pitch deck&rdquo;), and for emails sent from
          Mate-E the recipient, subject and time sent.
        </p>
        <p>
          For a suggested follow-up we keep the recipient, subject and reason until you track or
          dismiss it, then only the message ID so it isn&rsquo;t suggested again. The text of a scheduled email is kept only until it is sent
          or canceled.
        </p>
        <p>
          To create plans, event titles and times may be sent to our AI provider to process your request. To summarize a thread, draft a
          follow-up, work out what a reply means or check whether a sent email needs an answer, the text of those emails is sent to our
          AI provider for that request only. None of this is used to train AI models.
        </p>
        <p>
          We do not sell Google user data, use it for advertising, or use it to build profiles of you for any other purpose.
          People at Mate-E do not read your Google data unless you ask us to (for example, for support), it is needed for security or to
          comply with the law, or it has been aggregated and anonymized for internal operations.
        </p>
        <p>
          Mate-E&rsquo;s use and transfer of information received from Google APIs to any other app will adhere to the{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
        <p>
          You can disconnect Gmail in Mate-E at any time; we stop reading your email, cancel any scheduled emails, and delete the
          thread IDs and follow-up suggestions we kept.
        </p>
        <p>
          You can disconnect Google Calendar in Mate-E at any time. When you do, we stop syncing and delete the copies of your Google
          events stored by Mate-E. Events Mate-E already added to your Google Calendar stay there, and you can delete them in Google.
        </p>
        <p>
          You can also revoke Mate-E&rsquo;s access in your Google Account&rsquo;s{" "}
          <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">third-party access settings</a>;
          syncing and Gmail access then stop.
        </p>
      </section>

      <section>
        <h2>Service providers</h2>
        <p>We share information only with providers that help us run Mate-E, and only as needed to provide the service:</p>
        <ul>
          <li>Hosting and storage (Vercel, Neon database, Vercel Blob)</li>
          <li>Sign-in and account management (Clerk)</li>
          <li>AI processing (OpenAI and similar model providers), to generate plans, drafts and answers</li>
          <li>Email delivery (Resend)</li>
          <li>Payments (Stripe)</li>
        </ul>
        <p>We may also disclose information if required by law, or to protect the rights, safety and security of our users or Mate-E.</p>
      </section>

      <section>
        <h2>Retention, export and deletion</h2>
        <p>
          We keep your information while your account is active. From the <Link href="/account">Your data</Link> page you can download a
          copy of everything in your account, or delete your account.
        </p>
        <p>
          Deleting your account permanently removes your projects, tasks,
          events, memories, conversations and uploaded files, and cancels any active subscription. Copies in our providers&rsquo; backups
          expire on their regular backup schedule. We may keep limited records where the law requires it, such as payment records. If you had a free beta
          trial, we keep a one-way fingerprint of your email address (not the address itself) so the trial can only be used once.
        </p>
      </section>

      <section>
        <h2>Cookies</h2>
        <p>We use cookies and similar storage that are needed to keep you signed in and to make the app work. We do not use advertising cookies.</p>
      </section>

      <section>
        <h2>Security</h2>
        <p>
          Data is encrypted in transit, and access is limited to what is needed to run the service. No method of storage or
          transmission is completely secure, but we work to protect your information.
        </p>
      </section>

      <section>
        <h2>Age requirement</h2>
        <p>Mate-E is intended only for people 18 or older. We do not knowingly collect information from children.</p>
      </section>

      <section>
        <h2>Changes to this policy</h2>
        <p>
          We may update this policy. We will change the effective date above, and for significant changes we will notify you by email
          or in the app.
        </p>
      </section>

      <section>
        <h2>Contact</h2>
        <p>
          Questions or requests about your data: <a href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a>
        </p>
      </section>
    </LegalPage>
  );
}
