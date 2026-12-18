// Loaded before the tests (node --test --import): they must never see or touch the real user folder, ~/.mikrobo.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

process.env.MIKROBO_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-home-"));
