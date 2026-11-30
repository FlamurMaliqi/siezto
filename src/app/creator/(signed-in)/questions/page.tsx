import Link from "next/link";
import { connection } from "next/server";
import type { InstagramMessageKind } from "@/db/schema";
import { keepTextsDays, listQuestions } from "@/server/instagram";
import { requireCreator } from "../../session";
import { formatTime } from "../time";

const kindLabels: Record<InstagramMessageKind, string> = {
  message: "Message",
  comment: "Comment",
  story_reply: "Story reply",
  share: "Shared post",
};

// "Questions for you": what followers asked that the assistant left for the
// creator, and what it answered.
export default async function QuestionsPage() {
  await connection();
  const { db, creator } = await requireCreator();
  const { left, answered } = await listQuestions(db, creator.id);

  return (
    <main>
      <h1>Questions for you</h1>
      <p>
        What your followers asked that the assistant left for you, newest first. Answer them in Instagram: once you do,
        the assistant stays out of that chat.
      </p>
      {left.length === 0 ? (
        <p className="note">Nothing waiting for you.</p>
      ) : (
        <ul className="cards">
          {left.map((question) => (
            <li key={question.id} className="card">
              <Asked question={question} />
              <p className="note">{question.note ?? "The assistant left this for you."}</p>
            </li>
          ))}
        </ul>
      )}

      <h2>What the assistant answered</h2>
      {answered.length === 0 ? (
        <p className="note">
          Nothing yet. Turn the assistant on on your <Link href="/creator/instagram">Instagram page</Link>.
        </p>
      ) : (
        <ul className="cards">
          {answered.map((question) => (
            <li key={question.id} className="card">
              <Asked question={question} />
              {question.answer ? (
                <p className="quote">{question.answer}</p>
              ) : (
                <p className="note">The answer was deleted after {keepTextsDays} days.</p>
              )}
              <p className="numbers">
                <span>{question.outcome === "asked" ? "Asked which hotel" : `Answered ${question.answeredAt ? formatTime(question.answeredAt) : ""}`}</span>
                {question.outcome === "answered" && (
                  <span>
                    <strong>{question.clicks}</strong> {question.clicks === 1 ? "click" : "clicks"}
                  </span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="note">Followers&apos; messages and the answers are deleted after {keepTextsDays} days; the numbers stay.</p>
    </main>
  );
}

type Question = Awaited<ReturnType<typeof listQuestions>>["left"][number];

function Asked({ question }: { question: Question }) {
  return (
    <>
      <p className="numbers">
        <span className="tag">{kindLabels[question.kind]}</span>
        <span>{question.followerName ? `@${question.followerName}` : "A follower"}</span>
        <span>{formatTime(question.sentAt)}</span>
        {question.hotelName && <span>{question.hotelName}</span>}
        {question.permalink && (
          <a href={question.permalink} rel="noreferrer">
            The post
          </a>
        )}
      </p>
      {question.text ? (
        <p className="quote">{question.text}</p>
      ) : (
        <p className="note">
          {question.textsDeleted ? `The message was deleted after ${keepTextsDays} days.` : "No text."}
        </p>
      )}
    </>
  );
}
