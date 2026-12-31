import { runImport } from "./registry-source";
import { registries, type RegisterCode } from "../src/lib/registries";
import { refreshRegister } from "./national-import";

const isCode = (code: string): code is RegisterCode => Object.hasOwn(registries, code);

void runImport("international", async () => {
  const args = process.argv.slice(2).map((arg) => arg.toLowerCase());
  const codes = args.length ? [...new Set(args)] : Object.keys(registries);
  if (!codes.every(isCode)) throw new Error(`Choose register codes: ${Object.keys(registries).join(", ")}.`);
  for (const code of codes) await refreshRegister(code);
});
