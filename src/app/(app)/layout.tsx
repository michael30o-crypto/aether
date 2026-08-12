import Link from "next/link";
import Tour from "@/components/Tour";

const NAV = [
  { href: "/", label: "Dashboard", icon: "◆" },
  { href: "/registry", label: "Registry", icon: "✈" },
  { href: "/signals", label: "Signals", icon: "◉" },
  { href: "/intel", label: "Intelligence", icon: "◎" },
  { href: "/prospect", label: "Prospecting", icon: "☎" },
  { href: "/sequences", label: "Sequences", icon: "⧗" },
  { href: "/clients", label: "Clients", icon: "▣" },
  { href: "/listings", label: "Listings", icon: "◈" },
  { href: "/doccheck", label: "Doc Check", icon: "▦" },
  { href: "/contacts", label: "Contacts", icon: "▥" },
  { href: "/pipeline", label: "Pipeline", icon: "▤" },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex">
      <aside
        data-tour="nav"
        className="w-56 shrink-0 border-r border-line bg-bg2 flex flex-col print:hidden"
      >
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
        </nav>
        <div className="px-5 py-4 border-t border-line text-xs text-mut">
          <div className="text-ink">HighFort Group</div>
          <div className="text-dim">Admin</div>
        </div>
      </aside>
      <main className="flex-1 min-w-0 p-8">{children}</main>
      <Tour />
    </div>
  );
}
