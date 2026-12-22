# Third-party notices

## BilibiliSponsorBlock / BiliFlashDrop

- Repository: https://github.com/BilibiliSponsorBlock/plugin
- License: GNU General Public License v3.0 only (`GPL-3.0-only`); the full license text is in `plugins/jump/LICENSE`.
- Upstream attribution:
  - The plugin feature set and interaction design are adapted from BilibiliSponsorBlock/plugin, a community-maintained fork/port of SponsorBlock. The original SponsorBlock project was created and open-sourced by ajayyy (https://github.com/ajayyy/SponsorBlock); thanks also to the BilibiliSponsorBlock contributors.
  - The logo design is based on the original artwork by `@munadikieh` (https://github.com/munadikieh), as credited by the upstream project.
- Retained third-party material in this directory:
  - `assets/LogoSponsorBlocker.svg` — copied verbatim from upstream `public/icons/LogoSponsorBlocker.svg` (GPL-3.0-only).
  - `src/icon.ts` — contains the same upstream `LogoSponsorBlocker.svg` markup inlined as `JUMP_LOGO_SVG` and `JUMP_LOGO_DATA_URL` (copied verbatim, no visual modifications).
  - Feature set and interaction design adapted from the upstream plugin: skip categories, voting/submission, highlight/full-video labels, whitelist, uploader intro rules, sponsor regex rules, server fallback, WebDAV backup, notice cards, timeline markers, and shortcuts.
- Other upstream icon files from the initial import (`bolt.svg`, `lightbulb.svg`, `money.svg`, `music-note.svg`, `settings.svg`, `skip.svg`, and `IconSponsorBlocker*.png`) were not referenced by the plugin manifest or runtime and have been removed from `plugins/jump/assets/`. The non-upstream `heart.svg` from the initial import was also removed.
- Upstream revision: the exact upstream commit or tag from which the icons and behavior were originally ported could not be determined because the initial import predates this repository's version-control history; the icon files were taken from the upstream `public/icons/` directory at the time of import.

## Modifications (GPLv3 §5(a) notice)

- Modified on 2026-12-20 by the BiliWorkshop project.
- Changes: adapted the upstream plugin to the BiliWorkshop plugin runtime — Shadow DOM panel, `bili` API bridge, `bili.http` network layer, host-managed settings, Vue 3 + Antdv Next UI, and the other features described in `plugins/jump/README.md`.
- Corresponding source: the complete source for this plugin is in `plugins/jump/src/` in this repository. The built `plugins/jump/renderer.js` is generated from `plugins/jump/src/*.ts` by `@biliworkshop/cli`; it is not hand-edited.
- This plugin directory is distributed under `GPL-3.0-only`; the rest of the BiliWorkshop repository is licensed under MIT.
