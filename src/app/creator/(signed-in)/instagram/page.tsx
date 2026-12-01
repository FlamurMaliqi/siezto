import { connection } from "next/server";
import { ErrorNote } from "@/app/admin/error-note";
import { assistantFromEnv } from "@/lib/assistant";
import { instagramFromEnv } from "@/lib/instagram";
import { botRules } from "@/server/instagram-bot";
import {
  creatorHotels,
  getInstagramAccount,
  isConnected,
  keepTextsDays,
  listPostsWithNumbers,
  tipsMaxLength,
} from "@/server/instagram";
import { requireCreator } from "../../session";
import { formatDay } from "../time";

// The creator's Instagram: connecting it, the assistant's switch, the latest
// posts with the hotel each one shows, and tips per hotel.
export default async function InstagramPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ error, saved }, { db, creator }] = await Promise.all([searchParams, requireCreator()]);
  const [account, hotels, posts] = await Promise.all([
    getInstagramAccount(db, creator.id),
    creatorHotels(db, creator.id),
    listPostsWithNumbers(db, creator.id),
  ]);
  const connected = isConnected(account);
  const instagramReady = instagramFromEnv() !== null;
  const aiReady = assistantFromEnv() !== null;

  return (
    <main>
      <h1>Instagram</h1>
      <p>
        When followers ask about your hotels in comments and messages, your assistant answers for you, with your link
        and code. It always says it&apos;s an automatic answer.
      </p>
      <ErrorNote message={error} />
      {saved && <p className="done">Saved.</p>}
      {account?.problem && connected && (
        <p className="error" role="alert">
          {account.problem}
        </p>
      )}

      <h2>Your account</h2>
      {connected ? (
        <form method="post" action="/creator/instagram/disconnect" className="buttons">
          <span>
            Connected as <strong>@{account.username}</strong> since {formatDay(account.connectedAt)}.
          </span>
          <button>Disconnect</button>
        </form>
      ) : instagramReady ? (
        <>
          <p>
            Connect once, on Meta&apos;s page: log in with Instagram or Facebook and allow Creator Links. If it asks,
            pick your business portfolio and only the Instagram account your assistant should answer for.
          </p>
          <p className="note">
            You need a creator or business account. You can disconnect at any time, here or in Meta&apos;s settings.
          </p>
          <form method="post" action="/creator/instagram/connect" className="buttons">
            <button className="primary">Connect Instagram</button>
          </form>
        </>
      ) : (
        <p className="note">Instagram isn&apos;t set up on Creator Links yet, so you can&apos;t connect it now.</p>
      )}

      {connected && (
        <>
          <h2>Your assistant</h2>
          {!aiReady && (
            <p className="error" role="alert">
              The assistant can&apos;t answer yet: the AI isn&apos;t set up on Creator Links. Until it is, it sends
              nothing, and every question waits for you.
            </p>
          )}
          <form method="post" action="/creator/instagram/assistant" className="card switch">
            <p>
              The assistant is <strong className={account.assistantOn ? "done" : undefined}>{account.assistantOn ? "on" : "off"}</strong>.
            </p>
            <input type="hidden" name="on" value={account.assistantOn ? "" : "on"} />
            <button className={account.assistantOn ? undefined : "primary"}>
              {account.assistantOn ? "Turn it off" : "Turn it on"}
            </button>
          </form>
          <ul className="how">
            <li>It only answers people who wrote to you first, and only about your hotels.</li>
            <li>
              A message gets an answer within {botRules.messageHours} hours; a comment gets one private message, within{" "}
              {botRules.commentDays} days.
            </li>
            <li>At most {botRules.answersPerFollowerPerDay} answers per follower a day. Longer chats are for you.</li>
            <li>Once you answer someone yourself, it stays out of that chat.</li>
            <li>
              When it isn&apos;t sure, it sends nothing and the message goes on your{" "}
              <a href="/creator/questions">questions</a>. It deletes followers&apos; messages after {keepTextsDays} days.
            </li>
          </ul>

          <h2>Your latest posts</h2>
          <p className="note">The hotel each post shows. If the assistant guessed wrong, fix it: your choice sticks.</p>
          <form method="post" action="/creator/instagram/posts/refresh" className="buttons">
            <button>Fetch my latest posts</button>
          </form>
          {posts.length === 0 ? (
            <p>No posts yet.</p>
          ) : (
            <ul className="cards">
              {posts.map((post) => (
                <li key={post.id} className="card post">
                  {post.pictureUrl ? (
                    // Instagram's own picture address; no Next.js image optimizing for it.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={post.pictureUrl} alt="" referrerPolicy="no-referrer" />
                  ) : (
                    <span className="post-placeholder" />
                  )}
                  <div>
                    <p className="caption">
                      <span className="tag">{post.kind === "story" ? "Story" : "Post"}</span>{" "}
                      {post.postedAt ? <span className="note">{formatDay(post.postedAt)} </span> : null}
                      {post.permalink ? (
                        <a href={post.permalink} rel="noreferrer">
                          {shorten(post.caption) || "Open on Instagram"}
                        </a>
                      ) : (
                        shorten(post.caption)
                      )}
                    </p>
                    <form method="post" action="/creator/instagram/posts" className="inline post-hotel">
                      <input type="hidden" name="postId" value={post.id} />
                      <select name="hotelId" defaultValue={post.hotelId ?? ""} aria-label="The hotel this post shows">
                        <option value="">No hotel</option>
                        {hotels.map((hotel) => (
                          <option key={hotel.hotelId} value={hotel.hotelId}>
                            {hotel.name}
                          </option>
                        ))}
                      </select>
                      <button>Save</button>
                    </form>
                    <p className="note">
                      {post.hotelSetBy === "creator"
                        ? "You set this."
                        : post.hotelSetBy === "assistant"
                          ? post.hotelId
                            ? "The assistant's guess."
                            : "The assistant found no hotel."
                          : "Not looked at yet."}
                    </p>
                    <p className="numbers">
                      <span>
                        <strong>{post.questions}</strong> {post.questions === 1 ? "question" : "questions"}
                      </span>
                      <span>
                        <strong>{post.answers}</strong> {post.answers === 1 ? "answer" : "answers"}
                      </span>
                      <span>
                        <strong>{post.clicks}</strong> {post.clicks === 1 ? "click" : "clicks"}
                      </span>
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {hotels.length > 0 && (
        <>
          <h2>Tips for your assistant</h2>
          <p className="note">
            A few lines per hotel that only you know, like &quot;ask for the sea view&quot;. The assistant uses them in
            its answers.
          </p>
          <ul className="cards">
            {hotels.map((hotel) => (
              <li key={hotel.hotelId} className="card">
                <form method="post" action="/creator/instagram/tips" className="tips">
                  <input type="hidden" name="hotelId" value={hotel.hotelId} />
                  <label>
                    <strong>{hotel.name}</strong>
                    <textarea name="tips" rows={3} maxLength={tipsMaxLength} defaultValue={hotel.tips ?? ""} />
                  </label>
                  <button>Save tips</button>
                </form>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}

function shorten(caption: string | null): string {
  if (!caption) return "";
  return caption.length > 120 ? `${caption.slice(0, 117).trimEnd()}…` : caption;
}
