import Image from "next/image";
import Link from "next/link";
import Brand from "./Brand";
import { dataMode } from "@/lib/data-mode";

export default function AuthFrame({ children, signup = false, allowSignup = true }: {
  children: React.ReactNode; signup?: boolean; allowSignup?: boolean;
}) {
  return (
    <main className="auth">
      <div className="auth-photo" aria-hidden="true">
        <Image src={signup ? "/engine.webp" : "/arrival.webp"} fill alt="" unoptimized preload />
      </div>
      <section className="auth-panel">
        <Brand />
        <div className="auth-box">
          <p className="eyebrow">Private aviation intelligence</p>
          <h1>{signup ? "Create a workspace" : "Sign in"}</h1>
          {dataMode() === "sample" && <p className="hint mt-2">Sample environment. Use fictional records and documents only.</p>}
          {dataMode() === "registry" && process.env.NODE_ENV === "development" && <p className="hint mt-2">
            {signup ? "Search imported aircraft registers. Your contacts, buyers and deals start empty."
              : "Sign in to your local registry workspace."}
          </p>}
          {children}
          {signup ? <p>Already have an account? <Link href="/login">Sign in</Link></p>
            : allowSignup ? <p>New brokerage? <Link href="/signup">Create a workspace</Link></p>
            : <p>Need access? Ask your workspace owner to add you.</p>}
        </div>
      </section>
    </main>
  );
}
