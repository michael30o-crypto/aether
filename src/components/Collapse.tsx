/**
 * Collapse — noise control. Forms and explainers hide behind a single
 * line until the broker actually wants them. Pure <details>, no JS state.
 */
export default function Collapse({
  label,
  children,
  tone = "action",
}: {
  label: string;
  children: React.ReactNode;
  tone?: "action" | "hint";
}) {
  return (
    <details className="group open:basis-full mb-4">
      <summary
        className={tone === "action" ? "primary-button" : "secondary-button"}
      >
        <span aria-hidden="true" className="transition-transform group-open:rotate-90">▸</span>
        {label}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}
