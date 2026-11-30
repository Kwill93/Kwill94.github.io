# EdgeBoard: going-commercial checklist

Status as of December 2026. Nothing here is legal advice. The legal items are questions for a gaming attorney.

## 1. Hosting: move off GitHub Pages before making money

**Why:** GitHub's Pages limits say Pages "is not intended for or allowed to be used as a free web-hosting service to run your online business, e-commerce site, or any other website that is primarily directed at either facilitating commercial transactions or providing commercial software as a service (SaaS)" ([GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)).

**Ready to go:** `.github/workflows/deploy-cloudflare.yml` publishes `edge/` to Cloudflare Pages. Until the secrets exist, it skips. Cloudflare's free plan allows 500 builds a month ([Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits)). Their docs don't say whether `wrangler pages deploy` uploads count toward that, so deploys are throttled: after code changes, after the Daily Brief, and hourly from 10 AM to midnight ET. That comes to about 465 a month plus code changes. Check the usage counter after the first week; if direct uploads don't count, the schedule can be tightened. The GitHub Pages copy keeps its 15-minute injury updates either way.

**Your steps (about 15 minutes):**
1. Create a free Cloudflare account.
2. Create an API token with the **Cloudflare Pages: Edit** permission. Copy your **Account ID** from the dashboard.
3. In GitHub, go to the repo's Settings → Secrets and variables → Actions and add the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Optionally add the variable `CF_PAGES_PROJECT` (the default is `edgeboard`).
4. Run **Deploy EdgeBoard to Cloudflare Pages** from the Actions tab. The site appears at `edgeboard.pages.dev`.
5. Buy a domain, add it under Pages → Custom domains, then set the repo **variable** `SITE_URL` to `https://yourdomain.com/` so the Daily Brief links point there.
6. Once the new domain is live, retire the GitHub Pages copy, or replace it with a redirect page like the bar mitzvah one.

## 2. Data licensing

| Source | Used for | Commercial status | Action |
|---|---|---|---|
| **ESPN** (`site.api.espn.com`, unofficial) | Live scores, box scores, closing lines, injuries (NFL), schedules, news, team logos | **Not cleared.** No published terms for these endpoints. ESPN's official APIs were historically non-commercial or partner-only ([NextTV](https://www.nexttv.com/news/espn-frees-web-headline-feeds-caveats-306219)) | Replace with a licensed feed before charging, or get written permission. Team logos are trademarks, so drop them or license them. |
| **Open-Meteo** | Game-time weather | Free API is **non-commercial only**. Commercial use needs the paid customer API ([pricing](https://open-meteo.com/en/pricing), [terms](https://open-meteo.com/en/terms)). Data is CC BY 4.0, so attribution is required (now in the footer). | **Code ready:** add the secret `OPEN_METEO_API_KEY` and the workflow switches to the commercial hosts. |
| **nflverse** | NFL EPA, starting QBs, schedules with lines | The code is MIT-licensed, but "NFL data accessed by this package belong to their respective owners, and are governed by their terms of use" ([nflreadr](https://cloud.r-project.org/web/packages/nflreadr/refman/nflreadr.html)) | Ask the attorney. A licensed NFL play-by-play feed is the safe alternative. |
| **NBA official injury report** | Injury statuses | Published publicly by the NBA; NBA.com terms not reviewed | Ask the attorney. Licensed feeds (below) include injuries. |
| **CollegeFootballData.com** | College football EPA (optional) | Its terms say every tier carries **the same commercial-use rights**; tiers only set the call quota ([terms](https://collegefootballdata.com/terms)) | Fine. The key stays server-side in the workflow, never in the browser. |
| **The Odds API** | Multi-book odds | Paid plans; display terms not reviewed | Read their terms on the plan you buy. |
| **Buttondown** | Email list + sending | Commercial newsletter service | Fine. Upgrade past the free tier as the list grows. |

**Replacing ESPN.** One licensed vendor can cover scores, box scores, injuries and odds. SportsDataIO is the common choice. Third-party reports put it at roughly $250 a month and up per sport, with a median buyer paying about $16.5k a year ([Sports Economist](https://thesportseconomist.com/?p=19194), [Vendr](https://www.vendr.com/marketplace/sportsdataio)). Get a quote for NFL + NBA + NCAAF. The site's ESPN handling sits in `edge/shared.js` (site and newsletter) and `edge/scripts/update-data.mjs` (data jobs), so a vendor swap is contained to those files.

## 3. Legal: questions for a gaming attorney

1. **Affiliate licensing.** Most legal-betting states license or register affiliates, but the rules vary and sources conflict. New Jersey alone is described as both individual vendor registration and operator-held registration ([igbaffiliate](https://www.igbaffiliate.com/en/articles/regulation-compliance/the-licence-lowdown-which-us-states-are-worth-it-for-affiliates), [NJ DGE affiliate form](https://www.nj.gov/oag/ge/docs/Forms/AffiliateDueDiligenceLetter.pdf)). Which states should we launch affiliate links in first, and what does each require (CPA vs revenue share)?
2. **Paid picks.** Do any target states regulate selling betting advice ("tout" services) or require disclaimers?
3. **Data rights.** Can we use nflverse data and the NBA's public injury report commercially? What attribution is needed?
4. **Entity and tax.** Should we set up an LLC, and how is affiliate and subscription income handled?
5. **Required site changes.** Terms of use, affiliate disclosures (FTC), geolocation and age gating for sportsbook links, and responsible-gaming messaging requirements by state.

## 4. Other switches

- **Email:** create a Buttondown account. Put the username in `edge/config.js` (`buttondownUsername`) and add the secret `BUTTONDOWN_API_KEY`. Send yourself one test signup to confirm the form works.
- **Odds:** fix the `ODDS_API_KEY` secret. The current value is 164 characters long; a real key is 32.
- **College football EPA:** optionally add `CFBD_API_KEY` (free key at collegefootballdata.com/key).
