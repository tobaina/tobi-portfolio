# python3 tests/cash-application.e2e.py  Serves the repository and walks the prototype in Chromium.
import functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
REWRITE = {r["source"]: r["destination"] for r in json.load(open(ROOT + "/vercel.json"))["rewrites"] if "has" not in r}
class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]; self.path = REWRITE.get(path, path); super().do_GET()
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(H, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_port}"; done = []
def ok(name, cond): done.append((name, bool(cond))); print("ok  " if cond else "FAIL", name)
with sync_playwright() as p:
    b = p.chromium.launch()
    for w in (375, 768, 1440):
        g = b.new_page(viewport={"width": w, "height": 900}); errs, ext = [], []
        g.on("pageerror", lambda e: errs.append(str(e))); g.on("request", lambda r: ext.append(r.url) if not r.url.startswith((BASE, "data:")) else None)
        g.goto(BASE + "/finance/cash-application"); wide = lambda: g.evaluate("document.documentElement.scrollWidth") <= w
        shot = lambda n: SHOTS and g.screenshot(path=f"{SHOTS}/{w}-{n}.png", full_page=n != "guide")
        ok(f"{w} map has eight steps", g.locator("[data-step]").count() == 8); shot("top")
        g.click('[data-flow="proposed"]'); ok(f"{w} proposed map shows the assistant", g.locator(".step.assistant").count() == 2)
        ok(f"{w} queue has 24 payments", g.locator("#queue [data-id]").count() == 24)
        ok(f"{w} receipt is locked on an exact match", g.locator("#detail button:disabled").count() == 1 and "CAD 0.00" in g.inner_text(".tiles"))
        g.locator(".start").first.click(); steps = 0
        while g.locator('[data-a="next"]').count():
            if steps == 4: ok(f"{w} vague reply stays blocked", "Backup required" in g.inner_text(".banner")); shot("guide")
            g.click('[data-a="next"]'); steps += 1
            if steps > 12: break
        ok(f"{w} guide ends reconciled in nine steps", steps == 9 and "Reconciled" in g.inner_text(".banner")); ok(f"{w} batch filed by name", "2026-12-19 Maple Ridge Office, batch 4393" in g.inner_text("#tabp"))
        g.reload(); ok(f"{w} refresh keeps the work", "Reconciled" in g.inner_text(".banner")); shot("done")
        g.click('#guide [data-a="reset"]'); ok(f"{w} reset restores the start", "Backup required" in g.inner_text(".banner") and "18" in g.inner_text("#clock"))
        g.click('[data-a="explore"]')
        for f in g.locator("#queue [data-id]").evaluate_all("a=>a.map(x=>x.dataset.id)"):
            g.click(f'#queue [data-id="{f}"]')
            for t in ("receipt", "history", "proof"):
                if g.locator("#tab-" + t).count(): g.click("#tab-" + t)
            if not wide(): ok(f"{w} {f} overflows", False)
        ok(f"{w} every payment opens without sideways scroll", wide())
        g.click('#queue [data-id="P-002"]'); g.click('#detail [data-a="read"]'); g.click('#detail [data-a="enter"]'); ok(f"{w} tick box is required", "Confirm" in g.inner_text("#err"))
        g.check("#sure"); g.click('#detail [data-a="enter"]'); g.click('#detail [data-a="failarchive"]'); g.click('#detail [data-a="archive"]'); ok(f"{w} failed archive shown", "Archive failed" in g.inner_text(".banner"))
        g.click('#detail [data-a="archive"]'); g.click('#detail [data-a="mismatch"]'); ok(f"{w} mismatch opens an investigation", "Posting investigation" in g.inner_text(".banner"))
        g.click('#queue [data-id="P-014"]'); g.click('#detail [data-a="eligible"]'); ok(f"{w} classification needs a reason", "reason" in g.inner_text("#err"))
        g.fill("#find", "zzz"); ok(f"{w} empty search is explained", "No payment fits" in g.inner_text("#queue")); g.fill("#find", ""); g.click('[data-filter="excluded"]'); ok(f"{w} filter works", g.locator("#queue [data-id]").count() == 6)
        g.focus('[data-flow="proposed"]'); g.keyboard.press("ArrowLeft"); ok(f"{w} arrow keys switch the map", g.get_attribute('[data-flow="current"]', "aria-selected") == "true" and g.evaluate("document.activeElement.dataset.flow") == "current")
        g.focus('[data-step="3"]'); g.keyboard.press("Enter"); ok(f"{w} a step opens by keyboard", "Is there proof" in g.inner_text("#stepinfo"))
        ok(f"{w} nothing loads from outside", not ext); ok(f"{w} no script errors", not errs); g.close()
    g = b.new_page(viewport={"width": 1440, "height": 900}); g.goto(BASE + "/finance"); ok("portfolio links to the case study", g.locator('#cash a[href="/finance/cash-application"], a[href="/finance/cash-application"]').count() >= 1); b.close()
bad = [n for n, c in done if not c]; print(f"{len(done) - len(bad)} of {len(done)} passed"); sys.exit(bool(bad))
