import Link from "next/link";
import Brand from "@/components/Brand";

export default function NotFound() {
  return (
    <main className="fallback">
      <div className="surface">
        <Brand />
        <h1>Page unavailable</h1>
        <p>Check the address. If this was a private link, ask the sender for a new one.</p>
        <Link className="secondary-button" href="/">Back to Aether</Link>
      </div>
    </main>
  );
}
