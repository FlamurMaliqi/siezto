import { connection } from "next/server";
import { getDb } from "@/db";
import { peekSignInLink, signInRules } from "@/server/hotel-sign-in";

// The link in the sign-in email. Opening it doesn't use it up: the button
// does. So email scanners that open links can't spend it.
export default async function SignInLinkPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const found = await peekSignInLink(await getDb(), token);

  return (
    <main>
      <header className="hotel-header">
        <strong>Creator Links</strong>
      </header>
      {found ? (
        <>
          <h1>Sign in for {found.hotelName}</h1>
          <p>You&apos;ll stay signed in on this device for {signInRules.sessionDays} days.</p>
          <form method="post" action="/hotel/sign-in/verify" className="form">
            <input type="hidden" name="link" value={token} />
            <button className="primary">Sign in</button>
          </form>
        </>
      ) : (
        <>
          <h1>This link doesn&apos;t work anymore</h1>
          <p>
            Each link works once, for {signInRules.validMinutes} minutes. Type your email to get a new one.
          </p>
          <form method="post" action="/hotel/sign-in/send" className="form">
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <button className="primary">Send me a new link</button>
          </form>
        </>
      )}
    </main>
  );
}
