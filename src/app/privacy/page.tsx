import type { Metadata } from "next";
import { connection } from "next/server";
import { getDb } from "@/db";
import { getDeletion, keepTextsDays } from "@/server/instagram";

export const metadata: Metadata = { title: "Privacy · Creator Links" };

const dayFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

// Creator Links' privacy page, in plain English. Meta needs it for the
// Instagram app, and links people to it with ?deletion=<code> after a
// data-deletion request.
export default async function PrivacyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { deletion } = await searchParams;
  const request = typeof deletion === "string" && deletion ? await getDeletion(await getDb(), deletion) : null;
  const contact = process.env.PRIVACY_CONTACT_EMAIL;
  // PRIVACY_CONTACT_EMAIL must be set before Meta or anyone relies on this page.
  const writeToUs = contact ? <a href={`mailto:${contact}`}>{contact}</a> : "our contact address (still to be added)";

  return (
    <main className="creator-page privacy">
      <h1>Privacy</h1>
      <p className="note">Creator Links (a working name) · Last changed 30 November 2026</p>

      {typeof deletion === "string" && (
        <section className="card" aria-live="polite">
          <h2>Your deletion request</h2>
          {request?.doneAt ? (
            <p className="done">
              Request {request.code}: everything we had about that Instagram account was deleted on{" "}
              {dayFormat.format(request.doneAt)}.
            </p>
          ) : (
            <p>We don&apos;t know the code {deletion}. Please check it, or write to us at {writeToUs}.</p>
          )}
        </section>
      )}

      <p>
        Creator Links helps travel creators earn a commission when their followers book a hotel on the hotel&apos;s own
        website. Creators can let an assistant answer their followers&apos; questions about those hotels on Instagram.
        This page says what we keep, why, for how long, and how to have it deleted.
      </p>

      <h2>What we keep</h2>
      <ul className="how">
        <li>
          <strong>Creators:</strong> your name, your email, and the hotels, codes and links you have with us. If you
          connect Instagram: your account&apos;s name and ids, a key from Instagram that lets us read and answer your
          messages and comments (kept encrypted), your recent posts&apos; captions and links, which hotel each post shows,
          and the tips you write for the assistant.
        </li>
        <li>
          <strong>Followers who write to a creator who uses the assistant:</strong> your Instagram name and the id
          Instagram gives you for that creator, what you wrote, what the assistant answered, and when. If you reply to a
          story, the assistant looks at the story&apos;s picture to know which hotel you mean; we don&apos;t keep the
          picture.
        </li>
        <li>
          <strong>Guests who open a creator&apos;s link:</strong> only a count of the click. We set no cookie and keep
          nothing about you.
        </li>
        <li>
          <strong>Hotels:</strong> the sign-in emails and the bookings made with a creator&apos;s code, as agreed with
          each hotel.
        </li>
      </ul>

      <h2>Why</h2>
      <p>
        Only to answer followers&apos; questions about a creator&apos;s hotels for that creator, and to show the creator
        what was asked, what was answered and how often the links were clicked. We don&apos;t sell it, use it for ads,
        or use it to train AI.
      </p>

      <h2>Who else sees it</h2>
      <ul className="how">
        <li>The creator sees their own followers&apos; questions and the answers, on their Creator Links page.</li>
        <li>Instagram (Meta) carries the messages, as with any message on Instagram.</li>
        <li>
          Anthropic&apos;s AI, Claude, reads a follower&apos;s question and the hotel&apos;s details to write the answer.
          It works for us and doesn&apos;t keep them for itself.
        </li>
      </ul>

      <h2>How long</h2>
      <ul className="how">
        <li>
          Followers&apos; messages, names and ids, and the answers, are deleted after {keepTextsDays} days. Only the
          counts stay, like &quot;3 questions about this post&quot;.
        </li>
        <li>
          The Instagram key is deleted as soon as the creator disconnects Instagram. A creator&apos;s other details stay
          while they work with us, and are deleted when they ask.
        </li>
      </ul>

      <h2>How to have it deleted</h2>
      <ul className="how">
        <li>
          <strong>Creators:</strong> disconnect Instagram on your Instagram page with us, or remove Creator Links in
          Instagram (Settings, then Website permissions, then Apps and websites) or in your Meta business settings
          (Integrations, then Connected apps), and ask for your data to be deleted.
          We then delete your account&apos;s posts, messages and numbers with us, and give you a code to check it here.
        </li>
        <li>
          <strong>Followers:</strong> write to us at {writeToUs} with your Instagram name and the creator you wrote to,
          and we delete what we have about you. Your messages are deleted after {keepTextsDays} days anyway.
        </li>
        <li>For anything else, or to see what we keep about you, write to us at {writeToUs}.</li>
      </ul>
    </main>
  );
}
