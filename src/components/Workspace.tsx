"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookUser, BriefcaseBusiness, CalendarClock, ChevronRight, ChartNoAxesCombined,
  Ellipsis, Files, House, Layers, LogOut, Menu, Plane, Search, Send, Users, X,
} from "lucide-react";
import { logout } from "@/app/login/actions";
import { findRecords, type SearchHit } from "@/app/(app)/search";
import Brand from "./Brand";
import Tour from "./Tour";
import { SoundSwitch } from "./Feedback";

const navigation = [
  { href: "/", title: "Dashboard", icon: House, short: "Home" },
  { href: "/prospect", title: "Daily brief", icon: CalendarClock, short: "Brief" },
  { href: "/registry", title: "Aircraft", icon: Plane, short: "Aircraft" },
  { href: "/clients", title: "Buyers", icon: BriefcaseBusiness },
  { href: "/contacts", title: "Contacts", icon: BookUser },
  { href: "/pipeline", title: "Pipeline", icon: Layers, short: "Deals" },
  { href: "/market", title: "Market", icon: ChartNoAxesCombined },
  { href: "/sequences", title: "Outreach", icon: Send },
  { href: "/closing", title: "Deal rooms", icon: Files },
  { href: "/team", title: "Team", icon: Users },
];

function QuickSearch() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [response, setResponse] = useState<{ q: string; results: SearchHit[]; error?: string }>();
  const term = query.trim();
  const ready = response?.q === term;
  const results = ready ? response.results : [];

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" &&
          !document.querySelector("dialog[open]")) {
        event.preventDefault();
        dialog.current?.showModal();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    if (term.length < 2) return;
    let valid = true;
    const timer = window.setTimeout(async () => {
      try {
        const payload = await findRecords(term);
        if (valid) setResponse({ ...payload, q: term });
      } catch (error) {
        console.error("[search]", error instanceof Error ? error.name : "Request failed");
        if (valid) setResponse({ q: term, results: [], error: "Search unavailable. Check your connection or reload the page." });
      }
    }, 250);
    return () => { valid = false; window.clearTimeout(timer); };
  }, [term]);

  const links = term.length === 0
    ? navigation.map(item => ({ type: "Go to", title: item.title, detail: "", href: item.href }))
    : results;
  const close = () => dialog.current?.close();
  return (
    <>
      <button className="quick-search" aria-keyshortcuts="Control+k Meta+k" aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}>
        <Search /><span className="sr-only min-[901px]:not-sr-only">Search aircraft, owners, deals</span><kbd>Ctrl K</kbd>
      </button>
      <dialog ref={dialog} className="search-dialog" aria-label="Search workspace"
        onClose={() => { setQuery(""); setResponse(undefined); }}
        onKeyDown={event => {
          if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
          const items = [...event.currentTarget.querySelectorAll<HTMLElement>("input, a")];
          const index = items.findIndex(item => item === document.activeElement);
          if (index < 0) return;
          if (event.key === "Enter") {
            if (index === 0 && term && ready && results.length) {
              event.preventDefault();
              items[1]?.click();
            }
            return;
          }
          event.preventDefault();
          items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
        }}>
        <div className="search-input">
          <Search />
          <input aria-label="Search aircraft, buyers, contacts or deals" placeholder="Tail, serial, owner, buyer or deal"
            value={query} onChange={event => setQuery(event.target.value)} maxLength={80} autoComplete="off" />
          <button className="icon-button" aria-label="Close search" onClick={close}><X /></button>
        </div>
        <div className="search-results">
          <p role="status" className="hint">
            {!term ? "Jump to" : term.length < 2 ? "Type at least two characters." : !ready ? "Searching…" :
              response.error ?? (results.length ? `${results.length} matches` : "No workspace matches.")}
          </p>
          {links.map(item => (
            <Link key={item.href} href={item.href} onClick={close} prefetch={false}>
              <span>{item.title}{item.detail && <small>{item.detail}</small>}</span>
              <span className="hint">{item.type}</span><ChevronRight size={16} />
            </Link>
          ))}
          {term.length >= 2 && <Link className="text-acc" href={`/registry?q=${encodeURIComponent(term)}`} onClick={close}>
            Search the full registry <ChevronRight size={16} />
          </Link>}
        </div>
      </dialog>
    </>
  );
}

export default function Workspace({ name, organization, preview, children }: {
  name: string; organization: string; preview: string | null; children: ReactNode;
}) {
  const path = usePathname();
  const menu = useRef<HTMLDialogElement>(null);
  const initials = name.split(/\s+/).map(p => p[0]).join("").slice(0, 2).toUpperCase();
  const active = navigation.find(n => n.href === path || path.startsWith(n.href + "/"));
  const close = () => menu.current?.close();
  const links = navigation.map(item => (
    <Link key={item.href} href={item.href} onClick={close} prefetch={false}
      aria-current={item === active ? "page" : undefined}>
      <item.icon />{item.title}
    </Link>
  ));
  const signOut = <form action={logout}><button className="nav-action"><LogOut />Sign out</button></form>;
  return (
    <div className="workspace">
      <a className="skip" href="#workspace">Skip navigation</a>
      <header className="topbar">
        <Link className="home-brand" href="/">
          <Brand /><span className="sr-only">Home</span>
          {preview && <span className="preview-tag">{preview}</span>}
        </Link>
        <div className="breadcrumb"><span>{organization}</span><ChevronRight size={16} /><strong>{active?.title}</strong></div>
        <QuickSearch />
        <SoundSwitch />
        <Tour />
        <Link className="account" href="/team">
          <span className="avatar">{initials}</span><span className="sr-only">Team and account for {name}</span>
        </Link>
        <button className="icon-button phone-menu" aria-label="Open navigation" onClick={() => menu.current?.showModal()}><Menu /></button>
      </header>
      <aside className="sidebar">
        <nav aria-label="Workspace">{links}</nav>
        <div className="sidebar-foot">{signOut}
          <Link className="profile" href="/team"><span className="avatar">{initials}</span>
            <span><strong>{name}</strong><small>{organization}</small></span>
          </Link>
        </div>
      </aside>
      <main id="workspace" tabIndex={-1} className="app-main">{children}</main>
      <nav aria-label="Mobile navigation" className="phone-tabs">
        {navigation.filter(item => item.short).map(item => (
          <Link key={item.href} href={item.href} prefetch={false} aria-current={item === active ? "page" : undefined}>
            <item.icon />{item.short}
          </Link>
        ))}
        <button data-current={!active?.short} onClick={() => menu.current?.showModal()}><Ellipsis />More</button>
      </nav>
      <dialog className="sheet nav-sheet" ref={menu} aria-label="Workspace navigation">
        <div className="panel-heading"><strong>{organization}</strong>
          <button className="icon-button" aria-label="Close navigation" onClick={close}><X /></button>
        </div>
        <nav aria-label="All pages">{links}</nav>
        <div className="actions">{signOut}</div>
      </dialog>
    </div>
  );
}
