// Makes one self contained file from the page and its modules, for sharing or offline use.
// Run: node cash-application/export.mjs <output.html>
import { readFileSync as r, writeFileSync } from "node:fs";
const at = f => new URL(f, import.meta.url), strip = s => s.replace(/^import .*?;\n/gms, "").replace(/^export /gm, "");
let page = r(at("../cash-application.html"), "utf8");
let css = r(at("styles.css"), "utf8").replace(/url\("\/fonts\/([^"]+)"\)/g, (_, f) => `url("data:font/woff2;base64,${r(at("../fonts/" + f)).toString("base64")}")`);
page = page.replace(/<link rel="stylesheet" href="\/cash-application\/styles\.css">/, () => `<style>${css}</style>`)
  .replace(/<script type="module" src="\/cash-application\/app\.js"><\/script>/, () => `<script type="module">\n${["fixtures.js", "adapters.js", "rules.js", "map.js", "app.js"].map(f => strip(r(at(f), "utf8"))).join("\n")}\n</script>`);
writeFileSync(process.argv[2] || "cash-application-standalone.html", page);
