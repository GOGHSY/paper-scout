# Privacy

Paper Scout has no server, no accounts and no analytics. Its developers receive nothing.

## What stays on your computer

Your library, PDFs, highlights, notes, questions and settings are stored in your browser profile. API keys are stored there too, unencrypted, and are left out of backups. Removing the extension deletes all of it.

## What is sent, and to whom

| Service                    | What it receives                                                                          | When                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| OpenAlex                   | Your keywords and journals, journal searches, and the IDs, titles and abstracts of papers | Checking for papers, looking up a paper, using the paper map |
| Crossref                   | Your keywords and journals, journal searches, and paper DOIs                              | Checking for papers, looking up a paper                      |
| arXiv                      | Your keywords and categories, and paper IDs                                               | Checking for papers if you turned arXiv on, and opening PDFs |
| Publishers' sites          | A normal request for the PDF, with your cookies for that site                             | Opening a PDF, after you allow that site                     |
| Anthropic (Claude)         | Your question and passages from your papers and notes                                     | Only if you add your own API key, and then only when you ask |
| Obsidian, on your computer | The notes, and the PDFs if you use the plugin                                             | Only when you send something                                 |

As with any website, these services also see your IP address. They handle what they receive under their own privacy policies.

The library fetches the PDFs of saved arXiv papers by itself, to draw their covers.

## Permissions

| Permission                                                 | Why                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------- |
| Storage                                                    | Keeps your library                                            |
| Alarms, notifications                                      | Checks for papers on a schedule and tells you about new ones  |
| Downloads                                                  | Makes vaults and backups in your Downloads folder             |
| Active tab, scripting                                      | Reads a paper's details from the page, only when you click    |
| Context menus                                              | Adds "Send selection to Obsidian" to the right-click menu     |
| Clipboard                                                  | Copies BibTeX, and passes long notes to Obsidian              |
| Sites: OpenAlex, Crossref, arXiv, Anthropic, this computer | The services above, and Obsidian's plugin                     |
| Other sites (optional)                                     | Fetches PDFs from a publisher. Firefox asks you for each site |
