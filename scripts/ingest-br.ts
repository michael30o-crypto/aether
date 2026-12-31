import { runImport } from "./registry-source";
import { refreshRegister } from "./national-import";

void runImport("anac-rab", () => refreshRegister("br"));
