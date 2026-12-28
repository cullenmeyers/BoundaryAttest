import { readFileSync } from "node:fs";
import { verifyHandoff } from "./fixture.js";

const args = process.argv.slice(2);
if (args.length !== 4) {
  console.error("Usage: verify.js EXPORT.ndjson RECEIPT.json RETAINED-PUBLIC.pem EXPECTED-SELECTION.json");
  process.exitCode = 2;
} else {
  try {
    const [file, receipt, key, selection] = args;
    const result = verifyHandoff(readFileSync(file), readFileSync(receipt, "utf8"),
      readFileSync(key, "utf8"), JSON.parse(readFileSync(selection, "utf8")));
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
