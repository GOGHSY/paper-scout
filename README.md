<p align="center"><img src="src/icons/icon.svg" width="88" alt=""></p>
<h1 align="center">Paper Scout</h1>
<p align="center">
  New research papers on your topics, from the journals you choose.<br>
  Read them, highlight them, see how they connect, and send them to Obsidian.<br>
  A Firefox extension. No account, and no AI needed.
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/library-dark.png">
  <img src="docs/images/library.png" alt="The library: papers as covers, with reading progress and highlights marked under each one">
</picture>

## What it does

**Finds new papers.** Pick topics and journals. Paper Scout checks them a few times a day and ranks what's new by how well it fits, learning from what you save and what you skip.

![The feed: new papers with the matching words marked](docs/images/feed.png)

**Helps you read.** Highlight in four colors, one each for findings, methods, questions and limitations, and add notes. It can also pick out a paper's key sentences.

![The reader: a PDF with highlights, and the same highlights listed beside it](docs/images/reader.png)

**Shows connections.** The paper map links papers that cite each other, share references or cover similar ground, and finds related papers you don't have yet.

![The paper map](docs/images/map.png)

**Answers questions.** Ask your library something and get the closest passages, with links to the page. The search runs on your computer.

**Works with Obsidian.** Send a paper to your vault as a note with its details, highlights and links to related papers. Paper Scout can also make a new vault with the PDFs in it.

**AI is optional.** If you add your own Claude API key, you also get written answers with page references, and paper briefs. Without one, nothing is sent to Claude.

## Install

On macOS or Linux, paste this into a terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/GOGHSY/paper-scout/main/install.sh | sh
```

It downloads the latest release and opens it in your browser. Choose **Add**, and Paper Scout takes you through picking topics and journals. Run the same command again to update; your library stays.

It works with Zen, Firefox Developer Edition, Firefox Nightly and Firefox ESR, version 140 or later. Paper Scout isn't signed by Mozilla yet, so those browsers need one setting changed, `xpinstall.signatures.required`. The installer asks before it changes it, because it allows every unsigned add-on, not only this one. You can [read the installer](install.sh) first.

<details>
<summary>Regular Firefox, Windows, or installing by hand</summary>

Download `paper-scout.xpi` from the [latest release](../../releases/latest).

- **Regular Firefox** only keeps signed add-ons, so for now you can try it until you close the browser: open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick the file.
- **The other browsers, on any system:** set `xpinstall.signatures.required` to `false` in `about:config`, then drag the file into the browser window.

</details>

## Obsidian

The first time you send a paper, Paper Scout asks where it should go:

| Choice                              | You get        | Setup                                                                                  |
| ----------------------------------- | -------------- | -------------------------------------------------------------------------------------- |
| Whichever vault is open in Obsidian | Notes          | None                                                                                   |
| A vault you name                    | Notes          | Type its name exactly as Obsidian shows it                                             |
| A new vault                         | Notes and PDFs | In Obsidian, choose **Open folder as vault** once and pick the new folder in Downloads |
| Local REST API plugin               | Notes and PDFs | Install that plugin in Obsidian and copy its key into Paper Scout                      |

A new vault has to stay in your Downloads folder, because browser extensions can't write anywhere else. You can switch vaults at any time, and each one keeps its own record of what was sent.

## Privacy

Your papers, highlights, notes and settings stay in your browser. There is no Paper Scout server and no tracking. To find papers, it asks public databases directly. [PRIVACY.md](PRIVACY.md) lists what each one receives.

Removing the extension deletes your library. **Settings > Backup** saves all of it to a file first.

## Good to know

- OpenAlex gives everyone a small free daily allowance, shared by all users of an internet connection. When it runs out, the feed carries on with Crossref and arXiv, but the map can't look up new links until the next day. A free [OpenAlex key](https://openalex.org/settings/api) in Settings gives you your own allowance.
- PDFs from arXiv open by themselves. For a journal's own site, Firefox first asks you to allow it. If a PDF still doesn't load, download it and drop it into the reader.
- Press `?` on the feed or in the reader to see the keyboard shortcuts.

## Develop

You need Node 22 or later.

```sh
npm install
npm run build     # builds dist/, which you can load from about:debugging
npm test          # unit tests
npm run check     # unit tests, plus the real extension in a headless browser
```

[CONTRIBUTING.md](CONTRIBUTING.md) explains how the code is laid out and how to propose a change.

## License

[MIT](LICENSE). The build lists the licenses of the libraries and fonts it includes in `THIRD_PARTY_LICENSES.txt`. Paper data comes from [OpenAlex](https://openalex.org), [Crossref](https://www.crossref.org) and [arXiv](https://arxiv.org). Paper Scout isn't affiliated with them, or with Obsidian, Mozilla or Anthropic.

The papers in the screenshots are published under CC BY 4.0. Their authors and links are in [demo-papers.json](scripts/demo-papers.json).
