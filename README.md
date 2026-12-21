# KLTZQU Portfolio

The active Pages build for [kltzqu.com](https://kltzqu.com/) uses the static portfolio in `site/`, structured content in `cms/content.json` and the templates in `cms/`. This branch adds an administration panel and a private GitHub App integration for `kltz4074/portfolio`. Production rollout is on hold.

See [SETUP.md](SETUP.md) for the active CMS, local review, authentication and release checklist. Run `node cms/build.mjs --serve` from the worktree root and open [local admin](http://127.0.0.1:4260/admin/). It cannot publish. The production editor uses GitHub sign-in through the Worker. Never enter provider credentials in the editor.

## Legacy editorial application

The following commands apply only to the separate Astro experiment in `editorial/`. Its content store, older authentication flow and routes are outside this branch's Pages build. Other legacy app and analytics identifiers are retained for historical compatibility.

With Node.js 24:

```sh
cd editorial
npm ci
npm run develop
npm run check
npm test
npm run build
npm run check:links
```
