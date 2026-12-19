# ARINX

ARINX is a video-sharing starter built for **Cloudflare Pages** with a deep-blue, glass-and-aurora interface styled like a focused YouTube. It includes a browsing feed, search and category filters, a custom player with resume and cinema mode, a vertical Shorts feed, watch history and Watch later (stored in the browser), accounts, uploads, likes, comments and creator subscriptions. The seeded sample catalog has been removed — the feed starts empty.

**Arinx AI** turns code or a short prompt into a playable animated scene. It uses Kilo's keyless `kilo-auto/free` router (no API key), stores the generated HTML/CSS animation in D1, and plays it in a sandboxed frame. Anyone can create a video — no account required.

**D1 is for text only; R2 stores every video and image.** Titles, descriptions, accounts, comments, series and metadata live in Cloudflare D1. Uploaded video files, posters, post images and series covers are written to an R2 bucket bound as `MEDIA` and streamed back with Range support, allowing uploads up to 50 MB. If the `MEDIA` binding is missing (for example before R2 is enabled on the account), uploads temporarily fall back to D1 so the site keeps working, and `/api/health` reports `r2: false`. You can also publish external links from **YouTube, Vimeo, Internet Archive, or a direct MP4/WebM/MOV URL** without copying any media.

This is **not a 1:1 functional equivalent of YouTube**. In particular it does not provide transcoding/adaptive streaming, live streaming, recommendation algorithms, moderation tooling, email verification/password reset, captions processing, notifications, monetization, or production-grade abuse prevention. Uploaded videos are public. The default limit is **16 MB per upload without R2** and 50 MB when R2 is bound. Before opening registration to the public, implement rate limiting, email verification, content moderation/reporting, copyright/takedown processes, and stronger operational controls. Creators must have the rights to their uploads and linked videos.

## Deploy with Cloudflare Pages

1. In Cloudflare, create a D1 database (for example `arinx-db`) for text data, and enable R2 to create a bucket (for example `arinx-media`) for video and images.
2. Apply all migrations to the D1 database in filename order: `0001_initial.sql`, `0002_admin_role.sql`, `0003_media_and_imports.sql`, `0004_suspensions_and_ai.sql`, and `0005_video_takedowns.sql`. For example, with Wrangler authenticated: `for f in migrations/*.sql; do npx wrangler d1 execute arinx-db --remote --file="$f"; done`. Apply them to a separate preview database as well if you use one. **Do not use the old PostgreSQL schema in `src/db` for this deployment.**
3. Connect this repository to Cloudflare Pages. Set the framework preset to **None**, build command to `npm run build`, and build output directory to `dist`. Use Node.js 20 or newer (set `NODE_VERSION` to `20` if needed). Pages automatically builds the `functions/` directory as Pages Functions.
4. In the Pages project's **Settings → Bindings**, add the D1 database binding named `DB` for both production and preview environments as appropriate. An optional R2 binding named `MEDIA` enables larger uploads (50 MB) and is used automatically when present. Redeploy after changing bindings. No secrets or API tokens are needed in the repository.
5. Visit your Pages URL. The sample catalog can be browsed without bindings, but accounts, uploads, likes, comments and subscriptions require the D1 binding and initialized database. Wikimedia media and external imports are hosted elsewhere, so their availability depends on those providers.

### Media storage and imports

- **R2 (primary):** when the `MEDIA` binding exists, videos (`videos/:id`), posters (`thumbs/:videoId`) and images (`images/:id`) are stored in R2 and D1 keeps only their keys and metadata. The upload limit is 50 MB, and `/api/media/:id` streams objects with HTTP Range support for seeking.
- **D1 fallback (temporary):** when `MEDIA` is not bound, uploads fall back to 512 KB BLOB chunks in D1 (`media_chunks`, `video_thumbs`, `post_images`) with a 16 MB limit so nothing breaks before R2 is enabled. Existing D1-stored media keeps playing after R2 is bound. `/api/health` reports `storage` (`"d1"` or `"r2"`), `r2` (boolean) and `uploadLimitMB`.
- **External links:** `POST /api/videos` accepts a URL and stores metadata only. YouTube and Vimeo are fetched through oEmbed for title/thumbnail and play in a privacy-friendly iframe; Internet Archive uses its embed player; direct MP4/WebM/MOV URLs play through a redirect to the source. Duplicate URLs are rejected. The source host must allow embedding/playback in a browser.
- There is no transcoding: upload a browser-compatible MP4 (H.264/AAC) or WebM for the widest support. D1 storage counts toward the database quota (5 GB free), so keep uploads small and moderate.

## Arinx AI (keyless)

- `POST /api/arinx-ai` accepts `{prompt, code, title, category, durationSec}`. It calls Kilo Gateway's OpenAI-compatible chat endpoint with the keyless auto-router **`kilo-auto/free`** (no API key; free tier is IP-rate-limited, roughly 200 requests/hour) and asks for a JSON scene description plus a self-contained HTML/CSS animation.
- Scripts and event handlers are stripped from generated HTML, which is stored in `ai_artifacts` and served from `GET /api/artifact/:id` with a strict CSP inside a sandboxed iframe. A matching video row (`provider: "arinx-ai"`) is created, so AI scenes appear in the feed, Shorts, search and the player like any other video.
- `POST /api/arinx-ai/stream` streams Kilo's tokens live to the studio (NDJSON `status`/`delta`/`done` events) and then stores the finished scene. The system prompt is deliberately tiny — “reply only with one complete HTML file” — and the server sanitizes scripts/handlers and serves the artifact with a strict CSP. A non-streaming `POST /api/arinx-ai` remains for clients that prefer a single response.
- Anonymous creations are attributed to a built-in `ARINX AI` system account. Signed-in creators keep their own name and role badge.

## Roles and moderation

- **Owner:** full owner panel — hire/demote admins, suspend any non-owner for a preset (1 hour to 1 year, 5 years, or until restored), restore accounts, temporarily take down/restore videos, and permanently delete accounts, videos or comments.
- **Admin:** can view the console, **temporarily suspend or restore regular `user` accounts (up to 30 days)**, and **temporarily take down/restore videos (up to 30 days)**. Admins cannot delete anything, change roles, suspend for a year/indefinitely, or manage other admins/the owner.
- Suspensions store `suspended` and `suspended_until` on `users` (`0` = until restored). Suspending ends all sessions and blocks login with an explanatory message; expired suspensions are cleared automatically on the next request. Video takedowns similarly hide a video from the public feed/media endpoints until restored or expired. The owner cannot be suspended or deleted, and nobody can manage their own account.
- Admin accounts display a blue tick before their name; the owner displays a blue crown.

## Troubleshooting: "The platform database is not configured"

This message means the Pages Function is deployed and running, but it cannot see a D1 binding named `DB` in the deployment that served your request. The frontend and the Function are fine — this is a configuration issue, not a code bug. Check these in order:

1. **Redeploy after adding the binding.** Bindings only take effect on new deployments. In the Cloudflare dashboard go to your Pages project → **Deployments** → **Retry deployment** (or push any commit) after adding or changing a binding in **Settings → Bindings**. If you added the `DB` binding just now, the currently live deployment still has no binding until you redeploy.
2. **Production vs Preview environments.** Bindings are configured separately for each environment. `your-project.pages.dev` is the production alias, so it needs the binding under **Production**. Preview deployments (branch previews and `<commit>.your-project.pages.dev`) need their own **Preview** binding. A binding added only to Production does not apply to preview deployments, and vice versa.
3. **Binding name must be exactly `DB`** (D1) and `MEDIA` (R2), case-sensitive. `DATABASE`, `d1`, `ARINX_DB` etc. will not be found by the code.
4. **The binding must be on the project that serves the domain.** If you have more than one Pages project connected to this repo, double-check you bound D1 on the project that actually serves `arinx.pages.dev` (**Workers & Pages → your project → Settings → Bindings**).
5. **Verify remotely with `/api/health`.** Every deployment exposes `https://<your-site>/api/health`, which returns JSON like `{"ok":true,"bindings":{"db":true,"media":false},"database":"ok","storage":"d1","uploadLimitMB":16}` (or `503` with `database` set to `not-configured` / `error`). `media:false` is fine — it only means R2 is not bound, so uploads use D1. This is the fastest way to confirm a redeploy picked up the binding — no dashboard access required.

Note on the D1 dashboard metrics: the queries you see there include the migration you applied (`wrangler d1 execute ... --file=migrations/0001_initial.sql`) and any manual `wrangler d1 execute` calls you ran. The live site cannot query D1 at all until a deployment with the `DB` binding is live, so those metric entries are not proof the site is connected. After a successful redeploy, `/api/health` will report `database: "ok"` and account, upload, like, comment and subscription features will work.

If you prefer bindings in source control instead of the dashboard, run `npx wrangler pages download config <your-project-name>` locally (requires `wrangler login`), review the generated `wrangler.jsonc`, commit it, and redeploy. The Wrangler file becomes the source of truth for the project (the corresponding dashboard fields become read-only). See `wrangler.jsonc.example` for the shape of that file; replace the placeholders with your own values or use the `download config` output.

## Admin console

The live version includes a self-contained admin console at **`https://arinx.pages.dev/admin`**. It lets an administrator see site stats, search members, grant/revoke the `admin` role, delete accounts (along with their uploads, comments, likes and subscriptions), delete uploaded videos, and delete comments. Wikimedia Commons sample videos are external and are not deletable from the console.

Roles are stored on the `users` table (`user` → `admin` → `owner`):

- `user`: default for every new account.
- `admin`: can open the console, view member/video/comment data and moderate content.
- `owner`: like `admin`, plus the only account that can **grant** `admin`. The owner cannot be changed, demoted or deleted.

New accounts are **never** automatically admin — this project has no email verification, so email is not proof of identity. To promote yourself, first register normally on the site with the account you want to use, then run once:

```sh
npx wrangler d1 execute arinx-db --remote --command "UPDATE users SET role='owner' WHERE email='you@example.com'"
```

Your existing session picks up the new role on the next request (no sign-out needed). The console page itself is public HTML, but every `/api/admin/*` endpoint requires an `admin` or `owner` role; everyone else gets `403`.

## Local development

```sh
npm ci
npm run dev
npm run build
npm test
```

The test suite requires Node.js 22 or newer for its built-in SQLite test database.

Vite alone serves the frontend and the sample catalog; it does **not** run Pages Functions, so account and backend features need the Pages local runtime. For an integrated local test, install Wrangler, create a local configuration with `pages_build_output_dir = "dist"` and a D1 binding named `DB`, apply the migrations to the local D1 database, and run `npx wrangler pages dev dist` after building. R2 is optional. Do not commit real credentials or account IDs. The Vite preview and local dev server are not production deployments.

## Repository structure

- `web/`: Pages frontend (app shell, YouTube-style feed, reusable components, overlays, pages, player, Arinx AI studio and helpers), built by Vite. `web/catalog.json` is intentionally empty because seeded videos were removed.
- `functions/api/`: Pages Functions API, using the `DB` binding and an optional `MEDIA` (R2) binding. Includes chunked media serving, external link imports and role-gated `admin/*` moderation endpoints.
- `public/admin.html`: self-contained admin console (served at `/admin`).
- `migrations/`: D1 schema, applied in filename order.
- `wrangler.jsonc.example`: template for moving Pages bindings into source control (optional; see Troubleshooting).
- `src/`: previous Next.js/PostgreSQL implementation, retained for reference; it is not part of the Pages build and does not share data with the D1 version.
- `public/arinx.html`: previous standalone catalog, retained for reference.

No existing PostgreSQL accounts or videos are automatically migrated to D1. Plan a separate, verified data and media migration before switching an existing deployment.
