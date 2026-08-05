import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ALTIMETER — Aviation Deal Intelligence",
  description: "The CRM that tells you what to do Monday morning.",
};

const NAV = [
  { href: "/", label: "Dashboard", icon: "◆" },
  { href: "/registry", label: "Registry", icon: "✈" },
  { href: "/signals", label: "Signals", icon: "◉" },
  { href: "/intel", label: "Intelligence", icon: "◎" },
  { href: "/contacts", label: "Contacts", icon: "▥" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrains.variable} h-full antialiased`}
    >
      <body className="min-h-screen flex">
        <aside className="w-56 shrink-0 border-r border-line bg-bg2 flex flex-col">
          <div className="px-5 py-5 border-b border-line">
            <div className="font-mono font-bold tracking-widest text-ink">
              <span className="text-acc">▲</span> ALTIMETER
            </div>
            <div className="text-[11px] text-dim mt-1 font-mono">
              aviation deal intelligence
            </div>
          </div>
          <nav className="flex-1 py-3">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className="flex items-center gap-3 px-5 py-2.5 text-sm text-mut hover:text-ink hover:bg-panel transition-colors"
              >
                <span className="text-acc w-4 text-center">{n.icon}</span>
                {n.label}
              </Link>
            ))}
            <div className="px-5 pt-4 pb-1 text-[10px] uppercase tracking-widest text-dim font-mono">
              coming online
            </div>
            {["Pipeline"].map((l) => (
              <div
                key={l}
                className="flex items-center gap-3 px-5 py-2 text-sm text-dim cursor-not-allowed"
              >
                <span className="w-4 text-center">·</span>
                {l}
              </div>
            ))}
          </nav>
          <div className="px-5 py-4 border-t border-line text-xs text-mut">
            <div className="text-ink">HighFort Group</div>
            <div className="text-dim">Admin</div>
          </div>
        </aside>
        <main className="flex-1 min-w-0 p-8">{children}</main>
      </body>
    </html>
  );
}
