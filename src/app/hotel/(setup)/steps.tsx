import Link from "next/link";

// The setup's four steps, in order.
export const steps = [
  { path: "/hotel/website", title: "Your website" },
  { path: "/hotel/bookings", title: "How we hear about bookings" },
  { path: "/hotel/check", title: "Monthly check" },
  { path: "/hotel/perk", title: "Perk page" },
] as const;

export function StepHeading({ number }: { number: 1 | 2 | 3 | 4 }) {
  return (
    <>
      <p className="step-count">
        <Link href="/hotel">All steps</Link> · Step {number} of {steps.length}
      </p>
      <h1>{steps[number - 1].title}</h1>
    </>
  );
}
