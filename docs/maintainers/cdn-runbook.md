# CDN runbook

How to put `cdn.no-js.dev` on the Worker in [`cdn/`](../../cdn), and how to go
back. The design is in [ADR-003](../adr/ADR-003-versioned-cdn.md). Only the
owner of the domain and of the Cloudflare account can do these steps.

Cloudflare's rules below were read in its documentation on 2026-12-23. Check
the linked pages again before the switch.

## Limits and cost

| | Workers Free | Workers Paid |
|---|---|---|
| Requests | 100,000 per day, then error 1027 until midnight UTC | 10 million per month included, then $0.30 per million |
| CPU time | 10 ms per request | 30 million ms per month included |
| Price | none | from $5 per month |

- One visit counts as **two** requests, because
  [Workers Cache bills calls between entrypoints](https://developers.cloudflare.com/workers/cache/#pricing).
  The free plan therefore covers about 50,000 file requests per day.
- jsDelivr reported about 9,000 requests for core and Elements together in the
  30 days before this was written. The free plan is enough for that, but at its
  limit the CDN **stops for everyone** until the next day. Use the paid plan
  before you promote the versioned URLs.
- A [spending limit](https://developers.cloudflare.com/workers/platform/spend-management/)
  also stops the CDN, with error 1103. Prefer an email alert.

Sources: [limits](https://developers.cloudflare.com/workers/platform/limits/),
[pricing](https://developers.cloudflare.com/workers/platform/pricing/).

## 1. First deploy, to workers.dev

Nothing changes for users until section 4.

1. Create the Cloudflare account, or choose one, and set its `workers.dev`
   subdomain.
2. Create an [API token](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
   with one permission: **Workers Scripts: Edit**, for this account only. Add no
   zone permission. The host is attached in the dashboard, so the token never
   needs one. If the deploy is refused for a missing permission, add only the
   one that the error names.
3. In the GitHub repository, create the
   [environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
   `cdn`. Allow deployments only from the branch `main` and from tags `v*`, and
   add yourself as a required reviewer.
4. In that environment, add:
   - the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`;
   - the variable `CDN_BASE_URL`, with
     `https://nojs-cdn.<your subdomain>.workers.dev`.
5. Run the **CDN** workflow by hand on `main` and approve the deploy. Without
   the secrets, the deploy job stops before it installs anything.

The last step of the workflow checks every public URL on `CDN_BASE_URL`.

## 2. Checks on workers.dev

Workers Cache does not run locally, so these checks are the first real test of
the cache. Replace `$CDN` with the workers.dev URL.

```bash
# Every path, header and error case, against the current tags
cd cdn && npm ci && npm run versions && npm run test:live -- "$CDN"

# Compressed for browsers: expect content-encoding, and the ETag
curl -s -D - -o /dev/null -H 'Accept-Encoding: zstd, br, gzip' "$CDN/latest/no.js"

# The full file for a range request: expect 200
curl -s -D - -o /dev/null -r 0-99 "$CDN/latest/no.js"
```

Then check the cache:

1. Ask for the same exact version several times, with different query strings.
2. In the dashboard, open the Worker's **Metrics** and look at the cache
   numbers. `Origin` must show hits. Every request after the first one from the
   same location should be a hit.
3. Deploy again and repeat. The hits must continue, because the cache is shared
   across versions.

`cf-cache-status` is not a reliable signal here: the public entrypoint is not
cached, only the internal one is.

Last, open a local page with the workers.dev URL in its `<script>` tag, once
without attributes and once with an exact version, `integrity` and
`crossorigin="anonymous"`.

When all of this passes, create the **repository** variable `CDN_ENABLED` with
the value `true` (Settings → Secrets and variables → Actions → Variables; a
variable of the `cdn` environment has no effect). From then on, each `v*` tag
runs the workflow. Until then a tag's run shows as skipped, and only a manual run
deploys.

## 3. Choose how the host reaches the Worker

The domain uses Squarespace (formerly Google Domains) name servers. A Worker
needs a Cloudflare zone, so there are two options.

| | A. Move the zone to Cloudflare | B. Custom hostname from another zone |
|---|---|---|
| Name servers of `no-js.dev` | Change to Cloudflare | Stay |
| Email, site and docs records | Must all be copied | Not touched |
| `cdn-elements.no-js.dev` | Its forward must be rebuilt | Not touched |
| Needs | Nothing else | Another domain, active in the Cloudflare account, and payment details |
| Cost | Free plan | Free plan, [100 hostnames included](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/) |
| Certificate before the switch | After the zone is active: 15 minutes to 24 hours | Yes |
| Risk | Whole domain, email included | Only `cdn.no-js.dev` |

**Recommended: B.** It changes one DNS record, and the certificate is ready
before the switch. Choose A only if you want the whole domain on Cloudflare.

`.dev` domains accept HTTPS only. A host without a valid certificate is down,
so never switch before the certificate is active.

### Records that must survive

Public DNS on 2026-12-23. Compare it with the full list in the Squarespace
panel, because DNS cannot list records whose names are unknown.

| Name | Type | Purpose |
|---|---|---|
| `no-js.dev` | A ×4 | GitHub Pages: 185.199.108.153, .109.153, .110.153, .111.153 |
| `no-js.dev` | MX ×2 | Mailgun: priority 10 `mxa.mailgun.org`, `mxb.mailgun.org` |
| `no-js.dev` | TXT | SPF, `v=spf1 include:mailgun.org ~all` |
| `no-js.dev` | TXT | `google-site-verification=…` |
| `_dmarc` | TXT | DMARC, with `p=reject` |
| `krs._domainkey` | TXT | DKIM key |
| `www`, `elements`, `lsp` | CNAME | GitHub Pages |
| `cdn`, `cdn-elements` | CNAME | Squarespace forwards, `ext-sq.squarespace.com` |
| `_domainconnect` | CNAME | Squarespace |

DMARC is set to reject. If the SPF or DKIM record is lost, other servers refuse
the project's email.

## 4. The switch

Before either option:

- The checks of section 2 pass on workers.dev.
- Write down today's value and TTL of the `cdn` record.
- Lower the TTL of `cdn` to 300 seconds if the Squarespace panel allows it, and
  wait for the old TTL to pass. It was 14,400 seconds (4 hours), and it is the
  time a rollback takes.

### Option B, custom hostname

`example.dev` stands for the other domain, already
[active on Cloudflare](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/)
in the same account as the Worker.

1. In that zone, [enable Cloudflare for SaaS](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/enable/).
2. Add the DNS record `cdn-origin.example.dev`, `AAAA`, `100::`, **Proxied**, and
   set it as the [fallback origin](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/advanced-settings/worker-as-origin/).
   Wait until it is Active.
3. Add the Worker route `cdn.no-js.dev/*` in that zone, with the Worker
   `nojs-cdn`.
4. Add the custom hostname `cdn.no-js.dev`, with TXT certificate validation.
5. In Squarespace, add the two TXT records that Cloudflare shows. One proves the
   [hostname](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/domain-support/hostname-validation/pre-validation/)
   (`_cf-custom-hostname.cdn`), the other the
   [certificate](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/security/certificate-management/issue-and-validate/validate-certificates/txt/)
   (`_acme-challenge.cdn`).
6. Wait until **both** the hostname status and the certificate status are
   Active.
7. Test through Cloudflare before any user does. Take an address of
   `cdn-origin.example.dev` and run:

   ```bash
   curl -sI --resolve cdn.no-js.dev:443:<address> https://cdn.no-js.dev/latest/no.js
   ```

   Expect 200, a valid certificate and `X-NoJS-Version`.
8. Switch: in Squarespace, replace the `cdn` forward with a CNAME to
   `cdn-origin.example.dev`. If the panel has a forwarding rule for `cdn`, write
   it down before you remove it.

Turn off [Browser Integrity Check](https://developers.cloudflare.com/waf/tools/browser-integrity-check/)
and any bot protection for this host in that zone. They can block programs that
download the file. A renewed certificate is validated by itself while the CNAME
points to Cloudflare.

### Option A, whole zone

1. [Add `no-js.dev` to Cloudflare](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/).
   The scan of current records can miss some. Compare it with the table above
   and with the Squarespace panel, line by line.
2. Set **every** record to DNS only, `cdn` and `cdn-elements` included.
3. Confirm with Squarespace that its forwards keep working with other name
   servers. This was not verified. If they do not, both CDN hosts are down from
   step 5 until step 7, and option B is the safer choice.
4. Turn off DNSSEC at the registrar if it is on. It was off on 2026-12-23.
5. Change the name servers. Allow up to 24 hours. Send and receive a test email,
   and open the site and both docs sites.
6. Wait until the [Universal SSL certificate](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/enable-universal-ssl/)
   is active.
7. Add the Worker route `cdn.no-js.dev/*`
   ([routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)),
   then switch the `cdn` record to **Proxied**. A route is used instead of a
   [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
   because a custom domain cannot be created while the CNAME exists, and the
   route is undone with one click.
8. Keep `cdn-elements` working. If the forward stopped, add a
   [redirect rule](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/)
   for that host to
   `https://cdn.jsdelivr.net/gh/no-js-dev/nojs-elements@main/dist/iife/nojs-elements.js`,
   its target today, on a proxied `AAAA` record with the value `100::`.

Turn off Browser Integrity Check for this host here too.

### After the switch

1. Change the variable `CDN_BASE_URL` to `https://cdn.no-js.dev`, or delete it.
2. Run `npm run test:live -- https://cdn.no-js.dev` in `cdn/`.
3. Open <https://no-js.dev> and a page that uses `cdn-elements.no-js.dev`.
4. Watch the Worker's metrics and logs for one day. The Worker logs only its own
   errors, not visitors' requests.
5. Publish the documentation of the versioned URLs only after this day.

## 5. Rollback

| Problem | Action | Expected time |
|---|---|---|
| A bad Worker or version table | `npx wrangler rollback` in `cdn/`, or Deployments → Rollback in the dashboard | Seconds to a few minutes; Cloudflare gives no exact number |
| The host itself, option A | Set the `cdn` record back to DNS only | About 5 minutes, the [TTL of proxied records](https://developers.cloudflare.com/dns/manage-dns-records/reference/ttl/) |
| The host itself, option B | Restore the `cdn` record or forward in Squarespace | The TTL of the CNAME: 5 minutes if it was lowered, else up to 4 hours |

- Browsers keep an unversioned file for up to 5 minutes more, and some resolvers
  keep DNS longer than the TTL.
- A rollback goes back to a [previous version](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/),
  one of the 100 most recent. Aliases go back with it. The newest release then
  answers 404 until the next deploy.
- **Undoing the host is safe only before the versioned URLs are documented.** The
  old forward answers every path with the file from `main`. After the switch
  is public, pages with an exact version and `integrity` would stop loading the
  file. From then on, roll back the Worker, not the host.

## 6. Releases

While `CDN_ENABLED` is `true`, each `v*` tag of this repository runs the **CDN**
workflow. It builds the table from the tags of core and Elements, waits up to 20
minutes for jsDelivr, compares every file with its tag, runs the tests, waits
for your approval, deploys and checks the public URLs.

- **Elements:** run the workflow by hand after you tag it. A core tag deploys the
  Elements tags that exist at that moment.
- **A patch of an old line** adds its version and moves only its own `X.Y` alias.
- **The workflow fails on a hash:** a tag moved, or jsDelivr has other bytes. Do
  not deploy around it. Publish a new patch version.
- **The production check fails after a deploy:** the new Worker is already live.
  Roll it back, then look for the cause.
- **2.0:** to keep `/` on 1.x, set `CORE_ROOT` to `"1"` in
  `cdn/src/packages.js` before the tag.
