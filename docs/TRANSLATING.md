# Translating and reviewing a language pack

Cobalt Grid ships 33 language packs. Native speakers reviewed all of them up to 2.6.0. The 35 new formatting toolbar strings are not checked yet. New strings are added over time. When a pack gets new strings, set it back to `unreviewed` until someone checks them. If you speak one of these languages, corrections and reviews of new strings are the most useful help you can give.

## Where a pack lives

Each pack is one JSON file in `packages/react/locales-src`, named by its language code. The Swedish pack is `sv.json`. English is `en.json`. The generated TypeScript files are made from these. Never edit them by hand.

The first entry of each file is the review status:

```json
"_meta": { "review": "unreviewed" }
```

The other entries are `"key": "text"` pairs, in the same order as `en.json`.

## What to check

Read each string next to the English. Then set `localeText="<code>"` on a grid and look at the strings in use.

- Terminology. Use the words your language uses in Excel and LibreOffice Calc for sort, filter, pin, group, undo and pivot. One word for one idea in every string.
- Tone. Keep it neutral and polite. Match the form of address that business software in your language uses.
- Plurals. The strings take no plural forms. Where a count meets a noun, such as "{n} rows", check that the wording reads correctly for 1, 2, 5 and 21. A colon form such as "Rows: {n}" is a safe answer.
- Placeholders. Keep every placeholder such as `{count}`, `{name}` or `{col}` exactly as written. You may move one to fit your grammar. Do not translate it, add one or drop one.
- Word order. Check the sentences that join several placeholders, such as the announcements read by screen readers.
- Length. Strings must fit a button, a menu item and a column header. Prefer a shorter word over a longer one. The test run lists any string over 2.5 times the English length.
- Keys and code. Keyboard names such as Enter and Escape, file formats such as CSV, and the filter expression example stay as they are.

## Check your work

Run the tests for the packs:

```sh
npx vitest run scripts/locales-quality.test.ts
npm run locales
```

The first checks that every key is present, no key is extra, the placeholders match English, no sentence is left in English and no string is far too long. The second writes the generated files from your JSON.

## Mark a pack as reviewed

When you have read the whole pack and fixed what you found, change the status in the same file:

```json
"_meta": { "review": "reviewed" }
```

Then run `npm run locales`. `LOCALE_REVIEW` and the table in [API.md](API.md#locale-packs) show the new status. Change the table row to Reviewed in the same pull request. Say in the pull request who you are, in a line, and which language you speak natively.

## Send a pull request

1. Fork the repository on GitHub and create a branch such as `translate-sv`.
2. Edit `packages/react/locales-src/<code>.json`. Change only strings, and the status if you reviewed the whole pack.
3. Run the commands above.
4. Commit the JSON file and the generated files that `npm run locales` changed.
5. Open a pull request. List the terms you changed and why, in a few lines. A change of one word across many strings is easier to review if you name the old and new word.

To add a language that is not here, follow the steps in [CONTRIBUTING.md](../CONTRIBUTING.md#locale-catalogue).
