import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ErrorNote } from "@/app/admin/error-note";
import { currentCreator } from "../session";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  if (await currentCreator()) redirect("/creator");
  const { error } = await searchParams;

  return (
    <main>
      <header className="creator-header">
        <strong>Creator Links</strong>
      </header>
      <h1>Sign in</h1>
      <p>Type your email. We&apos;ll send you a link and a 6-digit code. No password needed.</p>
      <ErrorNote message={error} />
      <form method="post" action="/creator/sign-in/send" className="form">
        <label>
          Email
          <input name="email" type="email" autoComplete="email" placeholder="you@example.com" required />
        </label>
        <button className="primary">Send me a link</button>
      </form>
      <p className="note">
        Already have a code? <Link href="/creator/sign-in/code">Type it here</Link>.
      </p>
      <p className="note">For now, only creators that Creator Links invited can sign in.</p>
    </main>
  );
}
