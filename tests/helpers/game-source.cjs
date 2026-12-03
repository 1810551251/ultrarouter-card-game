const fs = require("node:fs");
const path = require("node:path");
const manifest = require("../../frontend/manifest.json");
function scriptPath(name) {
  const matches = manifest.scripts.filter(file => path.posix.basename(file) === name + ".js");
  if (matches.length !== 1) throw new Error("Unknown or ambiguous game script: " + name);
  return matches[0];
}
module.exports = { scriptPath };
