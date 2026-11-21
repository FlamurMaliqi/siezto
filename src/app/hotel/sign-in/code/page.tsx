import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { ErrorNote } from "@/app/admin/error-note";
import { normalizeEmail } from "@/server/hotel-sign-in";
import { signInEmailCookie } from "../../session";

export default async function CodePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ error }, cookieStore] = await Promise.all([searchParams, cookies()]);
  const email = normalizeEmail(cookieStore.get(signInEmailCookie)?.value ?? "");

  return (
    <main>
      <header className="hotel-header">
        <strong>Creator Links</strong>
      </header>
      <h1>Check your email</h1>
      {email ? (
        <p>
          If <strong>{email}</strong> belongs to a hotel, we&apos;ve sent a link and a 6-digit code to it. Open the link
          on this device, or type the code here.
        </p>
      ) : (
        <p>Type your hotel&apos;s email and the 6-digit code from our email.</p>
      )}
      <ErrorNote message={error} />
      <form method="post" action="/hotel/sign-in/verify" className="form">
        {email ? (
          <input type="hidden" name="email" value={email} />
        ) : (
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
        )}
        <label>
          6-digit code
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
            placeholder="123456"
            required
          />
        </label>
        <button className="primary">Sign in</button>
      </form>
      {email && (
        <form method="post" action="/hotel/sign-in/send" className="buttons">
          <input type="hidden" name="email" value={email} />
          <span className="note">No email after a few minutes?</span>
          <button>Send it again</button>
        </form>
      )}
      <p className="note">
        <Link href="/hotel/sign-in">Use another email</Link>
      </p>
    </main>
  );
}
