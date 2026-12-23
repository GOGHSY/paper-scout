# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome. For anything large, please open an issue first so we can agree on the direction. Be kind to each other.

## Principles

- **It works without AI.** Every feature needs a version that runs without a Claude key.
- **The library belongs to the reader.** Nothing leaves the browser without a clear reason, and any new service has to be added to [PRIVACY.md](PRIVACY.md).
- **Never lose someone's writing.** Obsidian notes are only added to, or changed between the `paper-scout` markers.
- **Plain JavaScript.** No framework. Please keep new dependencies rare.

## Set up

```sh
npm install
npm run build
```

Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick `dist/manifest.json`. After a change, build again and press **Reload** there. To install your copy for good, run `sh install.sh`.

## Where things are

| Path                  | What it does                                                                     |
| --------------------- | -------------------------------------------------------------------------------- |
| `src/app.js`          | Picks the page to show. The pages are in `src/pages/`                            |
| `src/shell.js`        | The sidebar and actions that pages share                                         |
| `src/reader.js`       | The PDF reader, highlights and questions about one paper                         |
| `src/popup.js`        | The toolbar button                                                               |
| `src/background.js`   | Scheduled checks, notifications and the right-click menu                         |
| `src/lib/sources.js`  | OpenAlex, Crossref and arXiv                                                     |
| `src/lib/store.js`    | What happens to papers: checking, saving, sending. `db.js` below it is IndexedDB |
| `src/lib/rank.js`     | Matching, ranking and search, all on this computer                               |
| `src/lib/obsidian.js` | Writes the notes. `vault.js` makes vaults, `send.js` ties it together            |
| `src/style.css`       | All styles. Colors are variables at the top, with a light and a dark value each  |

Two things that are easy to trip over:

- Firefox stops the background script after a short idle time. Pages therefore do their own work instead of sending it messages.
- pdf.js measures its pages with the default box model. Styles that change `box-sizing` or `.page` inside `.pdfViewer` shift the highlights or distort the zoom.

## Test

| Command               | What it checks                                                                           |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `npm run lint`        | Code style. `npm run format` fixes the formatting                                        |
| `npm test`            | Unit and installer tests, offline                                                        |
| `npm run check`       | Also runs the extension in a headless browser with a temporary profile. Uses the network |
| `npm run test:live`   | Whether the paper databases still answer the way we expect                               |
| `npm run screenshots` | Retakes the pictures in the README                                                       |

Set `BROWSER_BIN` if your browser isn't in the usual macOS place. The last three use OpenAlex's free daily allowance, so avoid running them over and over.

## Release

1. Change the version in `src/manifest.json` and `package.json`, and describe it in `CHANGELOG.md`.
2. Push a tag such as `v1.0.0`. GitHub builds the extension and drafts a release.
3. To get a signed file that installs in any Firefox, upload it at [addons.mozilla.org](https://addons.mozilla.org/developers/). The code is bundled, so Mozilla also asks for the source: attach the repository and give the build command, `npm ci && npm run package`.
