# Bundled libraries

Served from this app so documents and QR codes work without any outside site. Files are unmodified releases.

| Folder | Library | Version | License | Used for |
| --- | --- | --- | --- | --- |
| `pdfjs/` | pdfjs-dist (legacy build) | 4.10.38 | Apache-2.0 | Showing PDFs inside the training window |
| `mammoth/` | mammoth | 1.13.0 | BSD-2-Clause | Showing Word documents inside the training window |
| `spelling/` | cspell-trie-lib with @cspell/dict-en_us and @cspell/dict-people-names | See `package.json` | MIT | Spell check in text fields. Made from the npm packages by `npm run build`; not stored here |
| `qrcode/` | qrcode-generator | 2.0.4 | MIT | Training sign-in QR codes |

The spell checker is updated with `npm update`. Wrangler makes the files before `dev` and `deploy`.

To update one of the others, replace its files with the new release and change the version here.
