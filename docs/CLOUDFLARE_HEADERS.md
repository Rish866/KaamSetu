# Cloudflare in front of GitHub Pages: security headers, apex redirect, Turnstile

**Status (2026-12-01): not done.** KaamSetu has no Cloudflare account or API token in the repository, and DNS is
hosted at GoDaddy (name servers `ns77.domaincontrol.com`, `ns78.domaincontrol.com`). Moving the domain behind Cloudflare
needs the owner: a Cloudflare account, adding the zone, and changing the name servers at GoDaddy. Everything below is
ready to follow; nothing in it has been applied.

Why: GitHub Pages cannot send custom response headers (it ignores `public/_headers`). Today the site sends no HSTS,
X-Frame-Options, `frame-ancestors`, nosniff, Referrer-Policy or Permissions-Policy, so it can be embedded in another site
(clickjacking). The CSP `<meta>` tag (hashed `script-src`, Phase 1) works, but `frame-ancestors` is ignored in `<meta>`.

## 1. Current DNS (the rollback reference)
Read from public DNS on 2026-12-01. These must exist unchanged in Cloudflare before switching name servers.

| Name | Type | Value | TTL | Cloudflare proxy |
|------|------|-------|-----|------------------|
| `getkaamsetu.in` | A | 185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153 (GitHub Pages) | 600 | Proxied |
| `www` | CNAME | `rish866.github.io` | 3600 | Proxied |
| `getkaamsetu.in` | MX | 10 `mx.zoho.in`, 20 `mx2.zoho.in`, 50 `mx3.zoho.in` | 600 | DNS only (MX cannot be proxied) |
| `getkaamsetu.in` | TXT | `v=spf1 include:zoho.in ~all` | 600 | DNS only |
| `getkaamsetu.in` | TXT | `zoho-verification=zb09095332.zmverify.zoho.in` | 600 | DNS only |
| `zmail._domainkey` | TXT | Zoho DKIM key (copy the full value from GoDaddy) | 600 | DNS only |
| `_dmarc` | TXT | `v=DMARC1; p=quarantine; adkim=r; aspf=r; rua=mailto:dmarc_rua@onsecureserver.net;` | 3600 | DNS only |
| `resend._domainkey.send` | TXT | Resend DKIM key (copy the full value from GoDaddy) | 3600 | DNS only |
| `send.send` | CNAME | `send.forge.rmta.net` (Resend return path; resolves to MX `feedback.forge.rmta.net` and an SPF TXT) | 3600 | **DNS only** |
| `_github-pages-challenge-rish866` | TXT | only if present in GoDaddy (domain verification) | — | DNS only |

OWNER TO CONFIRM: compare this table with GoDaddy → DNS → Manage before switching; GoDaddy may hold records that public
lookups do not show (for example a domain-verification TXT). Cloudflare's import scan usually finds them all; check it.

## 2. Move the zone (owner, about 30 minutes, then name-server propagation)
1. Cloudflare → Add a site → `getkaamsetu.in` → Free plan. Let it scan, then make the records match section 1 exactly
   (proxy on only for the apex A records and `www`).
2. SSL/TLS → Overview → **Full (strict)**. GitHub Pages already has a Let's Encrypt certificate for both names (valid to
   2027-02-19), so strict validation works.
3. SSL/TLS → Edge Certificates: **Always Use HTTPS** on, minimum TLS 1.2, Automatic HTTPS Rewrites on. Do **not** enable
   HSTS here: the Transform Rule in section 3 sets it (setting both sends two headers).
4. GoDaddy → Domain → Name servers → change to the two Cloudflare name servers. Keep GoDaddy's DNS records (they are
   the rollback). Wait until `curl -sI https://www.getkaamsetu.in | grep -i '^server'` shows `cloudflare`.
5. GitHub → Settings → Pages must still show the custom domain as verified with **Enforce HTTPS** ticked.

Certificate renewal risk: GitHub renews its certificate itself. With the proxy on, GitHub sometimes cannot re-validate
the domain. Before 2027-02-01 check Settings → Pages. If it shows a certificate problem, switch the `www` and apex records
to DNS only for one hour so GitHub can renew, then switch the proxy back on (OWNER TO CONFIRM after the first renewal).

## 3. Rules (Cloudflare dashboard → Rules)

### 3a. Transform Rule: response headers on www
Rules → Transform Rules → Modify Response Header → Create rule.
* Name: `KaamSetu security headers`
* When: Custom filter expression `(http.host eq "www.getkaamsetu.in")`
* Then, **Set static** (not "Add", so a header can never appear twice):

| Header | Value |
|--------|-------|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |
| `X-Frame-Options` | `DENY` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` |
| `Content-Security-Policy` | `frame-ancestors 'none'; object-src 'none'; base-uri 'self'` |

Why the header CSP has only these directives: the full policy, with the `script-src` hash, is in the page's `<meta>`
tag and is generated for each build by `scripts/csp-hash.mjs`. Today the hash is the same on every build (it covers Expo's
fixed hydration line), but an Expo upgrade could change it. A header copy would then block the site until someone
updated the rule. Browsers enforce both policies, so the header only adds what a `<meta>` tag cannot do
(`frame-ancestors`), plus two harmless repeats.

`includeSubDomains` covers `send.getkaamsetu.in` and any future subdomain: every subdomain must then serve HTTPS. Mail
records are not affected. Do **not** add `preload` until the owner decides: it is hard to undo.

### 3b. Redirect Rule: apex → www (301)
Rules → Redirect Rules → Create rule → Single Redirect.
* When: `(http.host eq "getkaamsetu.in")`
* Then: Dynamic, expression `concat("https://www.getkaamsetu.in", http.request.uri.path)`, status **301**, preserve query string.
(GitHub Pages already redirects the apex to www; the rule makes the redirect happen at the edge, before Pages.)

### 3c. Turnstile site (for the sign-in forms)
Cloudflare → Turnstile → Add widget: name `KaamSetu`, hostname `www.getkaamsetu.in`, mode **Managed**.
* **Site key** (public) → GitHub → Settings → Secrets and variables → Actions → *Variables* → `EXPO_PUBLIC_TURNSTILE_SITE_KEY`,
  and add `EXPO_PUBLIC_TURNSTILE_SITE_KEY: ${{ vars.EXPO_PUBLIC_TURNSTILE_SITE_KEY }}` to the `env` of `pages.yml`
  (engineer). Redeploy. The widget then appears and tokens are sent, while the server does not check them yet.
* **Secret key** → Supabase Dashboard → Authentication → Attack Protection → CAPTCHA → Turnstile. **Do not switch CAPTCHA
  on yet.** The Android/iPhone apps have no widget and would stop signing in, and the production live journey cannot
  pass a real challenge. See docs/SECURITY.md, "CAPTCHA".

## 4. Check (`curl -I` checklist)
```bash
curl -sI https://www.getkaamsetu.in/ | grep -iE '^(server|strict-transport-security|x-frame-options|x-content-type-options|referrer-policy|permissions-policy|content-security-policy):'
#   server: cloudflare
#   strict-transport-security: max-age=31536000; includeSubDomains
#   x-frame-options: DENY
#   x-content-type-options: nosniff
#   referrer-policy: strict-origin-when-cross-origin
#   permissions-policy: camera=(), microphone=(), geolocation=(), payment=()
#   content-security-policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'
curl -sI https://getkaamsetu.in/some/path?x=1 | grep -iE '^(HTTP|location)'   # 301, location: https://www.getkaamsetu.in/some/path?x=1
curl -sI http://www.getkaamsetu.in/ | grep -iE '^(HTTP|location)'             # 301 to https://
node scripts/verify-production.mjs --site https://www.getkaamsetu.in --expect-schema 202612010002 --require-headers   # all checks pass
```
Embedding test: open a local HTML file containing `<iframe src="https://www.getkaamsetu.in"></iframe>` in Chrome. The
frame must stay empty, and the console shows a `frame-ancestors` refusal. Then run the "Website on GitHub Pages"
workflow and the live journey (both must stay green), and change `pages.yml` and `live-journey.yml` to call
`verify-production.mjs` with `--require-headers`.

## 5. Rollback
* **Header problem** (for example a policy blocks something): Rules → Transform Rules → disable `KaamSetu security
  headers`. It takes effect in seconds. HSTS stays cached in browsers for up to a year, but it only forces HTTPS, which
  the site already enforces.
* **Site unreachable through Cloudflare:** set the apex and `www` records to DNS only (grey cloud). Traffic goes straight
  to GitHub Pages within the record's TTL.
* **Full rollback:** GoDaddy → Name servers → back to `ns77.domaincontrol.com` / `ns78.domaincontrol.com`. The original
  records are still in GoDaddy (section 1). Propagation takes up to 48 hours. Mail is unaffected throughout as long as the
  mail records in section 1 exist in both places.
