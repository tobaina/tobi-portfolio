# Cash application case study

A design prototype. Email, the ERP, file storage and document reading are simulated with fictional records. Nothing is sent, read or posted, and no AI service is called.

Route: `/finance/cash-application`, linked from the Cash application project at `/finance#cash`.

## Run it

There is no build step.

```
npx vercel dev                                   # the site with its routes
node cash-application/export.mjs preview.html    # one file that opens on its own
```

A plain file server also works. Open `/cash-application.html` instead of the short route.

## Test it

```
node --test tests/cash-application.test.mjs      # rules
python3 tests/cash-application.e2e.py [folder]   # pages, needs Playwright for Python
```

Result on 22 December 2026: 45 of 45 rule tests pass, including all 24 scenarios. 61 of 61 page checks pass at 375, 768 and 1440 pixels. No failures.

`tests/cash-application-acceptance.csv` holds the expected answers. Only the tests read it. The page works out each status from the payment facts.

## Files

| File | Purpose |
| --- | --- |
| `cash-application.html` | The page |
| `cash-application/rules.js` | Decisions, guards and history. No page code |
| `cash-application/adapters.js` | Simulated Email, ERP and file storage |
| `cash-application/fixtures.js` | The 24 fictional payments |
| `cash-application/map.js` | Today and proposed process maps |
| `cash-application/app.js`, `styles.css` | Interface |
| `cash-application/export.mjs` | Makes the single file version |
| `vercel.json` | Adds the route |

## Known limits

- It is a design, not a system in use. Accuracy and time saved have not been measured.
- Work is kept in one browser tab and is cleared when the tab closes.
- There is one user, so roles and permissions are described and not enforced.
- Dates run on a demo clock. Weekends and holidays are not considered.
- Document reading shows prepared values. It does not test how well a real document would be read.
