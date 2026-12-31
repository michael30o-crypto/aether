import Link from "next/link";

/**
 * Workspace tab bar — one page, one job, tabs for its facets.
 * Server component; tabs are plain links so state lives in the URL.
 */
export default function WorkspaceTabs({
  tabs,
  active,
}: {
  tabs: { key: string; label: string; href: string }[];
  active: string;
}) {
  return (
    <nav className="workspace-tabs" aria-label="Workspace views">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={`workspace-tab ${t.key === active ? "is-active" : ""}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
