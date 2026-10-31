// Shows the message a form sent back in ?error=.
export function ErrorNote({ message }: { message: string | string[] | undefined }) {
  if (typeof message !== "string" || message === "") return null;
  return (
    <p className="error" role="alert">
      {message}
    </p>
  );
}
