# Notes on Litewrite

What is specific to this app. The rules that all our forks share are in
[AGENTS.md](AGENTS.md).

- **Upstream:** [litewrite/litewrite](https://github.com/litewrite/litewrite)
- **Live site:** <https://litewrite.pondersource.com>

Distraction-free notes app. Backbone + webpack, synced via remoteStorage
(also Dropbox/Google Drive). Static site, no server-side app logic.

## Test tiers

**Tier 1 - smoke** (fast, no backend): `npm run test:smoke`, or `npm test`
for lint + smoke. Playwright against `npm run dev` (webpack-dev-server on
:8000). Spec files: `tests/smoke/`, config: `playwright.config.js`.

The same command runs the tests in `tests/stub/`. They use the app on :8240,
where [tests/rs-stub](tests/rs-stub/README.md) replaces rs.js, so they can
check what is saved without a storage server. Run only these with
`npm run test:smoke -- --project=stub`.

**Tier 2 - acceptance** (real remoteStorage sync, containerised): `make
accept` or `npm run test:accept` - both just run `scripts/accept.sh`,
identically on a laptop and in CI (`.github/workflows/acceptance.yml`).
Brings up three containers via `docker-compose.acceptance.yml`: `app`
(built litewrite, served by `docker/app.Dockerfile`), `remotestorage` (a
real armadietto server, `docker/armadietto.conf.json`), `tests`
(`mcr.microsoft.com/playwright` image, browsers pre-installed - never run
`playwright install`). Spec files: `tests/acceptance/`, config:
`playwright.acceptance.config.js`. Image tags are pinned by digest; bump
deliberately, not silently.

## Where things live

- `src/` - app code (`litewrite.js` wires everything up in `main.js`)
- `src/shared-notes.js` - stores notes through `@pondersource/notes-module`, in
  the folder that Hyperdraft and Notes Together use too, and leaves the fields
  of those apps alone
- `src/conflicts.js` - when a note changed here and elsewhere, shows the version
  of the storage and a notice with a button to use the replaced one
- `src/native-notes.js` - on Solid, LWS, NextGraph and Atomic, new notes are
  saved in the format of the storage, with `notesSession` from the same module.
  JSON notes stay where they are until the person converts them. The address of
  a shared note is kept in `/documents/litewrite/` (`src/share-links.js`), and
  the position of the cursor on the device
- The Atomic drive version is built from the same `src/`, `index.html` body and
  `style/litewrite.css`. A change there changes its checksum, so the code above
  is in files that it does not use
- `lib/` - vendored/patched third-party code, aliased in webpack config
- `scripts/webpack.config.js`, `scripts/server.js` - build and prod server
- `style/`, `img/` - static assets copied straight into the deploy

## Deploy

`.github/workflows/deploy.yml` builds and publishes to the `gh-pages`
branch on every push to `main`, serving https://litewrite.pondersource.com. Static
files only (`index.html`, `litewrite.min.js`, `service-worker.js`,
`style/`, `img/`) - no Docker involved in the real deploy.

## Conventions

- `standard` style: no semicolons, single quotes, no unused vars (`npm run lint` / `npm run format`)
- CommonJS (`require`/`module.exports`) throughout, not ESM

The Atomic version is built with `npm run build:atomic`.
`scripts/atomic-release.sha384` holds the checksum that the deploy expects.
