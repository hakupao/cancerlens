# Fonts

IBM Plex Sans and IBM Plex Mono, self-hosted, for Latin letters and digits. Licence: SIL Open Font
License 1.1, in [`LICENSE.txt`](LICENSE.txt) (`Copyright © 2017 IBM Corp. with Reserved Font
Name "Plex"`). Source: <https://github.com/IBM/plex>.

The files are IBM's own unicode-range split files, copied **unmodified** from the official npm
packages. Because "Plex" is a Reserved Font Name, the fonts are not subset or otherwise changed
here; only whole upstream slices are used, so every file is the Original Version.

| Folder       | Package                | Files                                                                               |
| ------------ | ---------------------- | ----------------------------------------------------------------------------------- |
| `plex-sans/` | `@ibm/plex-sans@1.1.0` | `fonts/split/woff2/IBMPlexSans-{Regular,Medium,SemiBold}-{Latin1,Latin2,Latin3,Pi}` |
| `plex-mono/` | `@ibm/plex-mono@2.5.0` | `fonts/split/woff2/IBMPlexMono-{Regular,Medium}-{Latin1,Latin2,Latin3,Pi}`          |

Each folder also keeps the package's own per-weight CSS (`IBMPlex*-<Weight>.css`) unchanged.
`node scripts/build-font-css.ts` turns those into the rules the site uses, `src/app/fonts.css`:
it makes the URLs site-absolute, drops `local()` sources, adds `font-display: swap` and leaves out
faces whose file is not here (Cyrillic, Greek). `scripts/tests/fonts.test.ts` checks that the
file is current.

The files are vendored rather than installed because the packages run an install-time telemetry
script; copying the files keeps installs free of it.

Japanese and Simplified Chinese text uses the visitor's system fonts (the per-language stacks in
`src/app/globals.css`); no CJK font is shipped.
