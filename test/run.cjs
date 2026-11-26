const { readdirSync } = require("node:fs");
const { join } = require("node:path");

// Run in one process so the suite also works where child-process IPC is blocked.
for (const file of readdirSync(__dirname).filter((name) => name.endsWith(".test.cjs")).sort()) {
  require(join(__dirname, file));
}
