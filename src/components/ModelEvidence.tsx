import type { identifyModel } from "@/lib/aircraft-models";

export default function ModelEvidence({
  profile,
  serialRule,
}: Pick<ReturnType<typeof identifyModel>, "profile" | "serialRule">) {
  if (!profile) return null;
  return (
    <div className="model-evidence">
      <span>{profile.rangeNm.toLocaleString("en-US")} nm published range</span>
      <span>{profile.passengers} passengers · reference cabin</span>
      <a href={profile.source} target="_blank" rel="noreferrer">
        Model specs
      </a>
      {serialRule && (
        <span className="basis">
          {serialRule.reason}{" "}
          <a href={serialRule.source} target="_blank" rel="noreferrer">
            Type certificate
          </a>
        </span>
      )}
    </div>
  );
}
