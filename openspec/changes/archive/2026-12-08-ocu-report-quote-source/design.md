# Design

## Context

- `validateScript(text, tables = {}, options = {})` (`script-schema.mjs:1035`) is shared with the renderer, which calls `validateScript(JSON.stringify(script), tables ?? {})` (`Explainer.tsx:111`).
- The CLI reads tables in `kit-io.mjs`. `tablesFor` reads them for `readScript`; `check-rules.mjs` and `render.mjs` read their own. The check snapshot hashes the table bytes that stage 1 judged (`check-rules.mjs:359-366`, `project-hash.mjs:146-150`), and only for a report (`referencedTables`).
- `resolveData(data, tables)` (`report-data.mjs:316`) returns errors `{index, id, message}`. `reportResult` maps them to `data[i]` with `limit: null` (`script-schema.mjs:1007-1015`).
- The quote rule (`quoteHolds`) normalizes a quote this way:
  - it deletes `INVISIBLE` (`[\p{Cf}\p{Default_Ignorable_Code_Point}]`);
  - it deletes `SEPARATOR`, a `,` or `，` between an ASCII digit and exactly three ASCII digits;
  - its whitespace class is `SPACE` (`\p{Zs}`, tab);
  - it bounds a value with `CLEAR_BEFORE`: no `\p{Nd}`, `.`, `．`, dash or sign before it, and no grouped-number tail.

## Decisions

1. **The text lives in `request.txt`, in the project root, written by the model.** Writing it needs no new command. It is not under `data/`, so it does not collide with the table loader.
2. **Matching.**
   - **Normalization.** `norm(s)` applies to both the quote and the request text:
     - delete `INVISIBLE`;
     - delete `SEPARATOR`;
     - delete `SPACE` characters and line breaks (`\r`, `\n`).

     Digits are not folded: a full-width digit in the quote must be full-width in the request.

   - **A match.** `norm(quote)` occurs in `norm(request)`, and its boundaries are judged on the request's _intact_ form: `INVISIBLE` and `SEPARATOR` are applied, but whitespace and line breaks are kept. The normalized offsets map back to that form. Boundaries on the intact form are what `quoteHolds` judges inside a quote, so a bullet `- `, a list number `1. ` or a line break never joins a number.
     - **Before**, when the quote starts with a `\p{Nd}`, or with a sign (`-`, `−`, `±`, `+`) followed by a `\p{Nd}`: `CLEAR_BEFORE` holds at the match start. It forbids a digit, point, dash or sign right before, and a grouped-number tail (`\p{Nd}` followed by a run of whitespace, `,`, `，`, `'` or `’`). So 「1, 260万元」 does not yield 「260万元」, and 「3-5%」 does not yield 「-5%」.
     - **After**, when the quote ends with a `\p{Nd}`: `CLEAR_AFTER_BARE` holds at the match end, so no digit, `.`+digit, whitespace+digit, magnitude or percent sign may follow. When the quote ends with a magnitude character: `CLEAR_AFTER_UNIT` holds, so no further magnitude may follow. So 「同比增长18」 does not match 「同比增长18%」, and 「市场规模5万」 does not match 「市场规模5万亿元」.
   - **Examples.**
     - 「8人」 does not match inside 「实际到岗48人」;
     - 「60万元」 does not match inside 「1260万元」;
     - 「2家」 does not match inside 「12家」;
     - 「销售额1260万元」 matches 「销售额 1,260 万元」;
     - 「2024年销售额1260万元」 matches 「- 2024年销售额1260万元」, and 「销售额：1260」 matches 「销售额：1260\n2024年目标1500」.
   - **Accepted gap.** A real coincidental match, such as `12人` against 「销售岗12人」, still passes. The eval material check stays the independent oracle.

3. **Reading `request.txt`.** The CLI reads it only when the script parses as a report, the same condition under which it reads tables. It follows `readTables`' rules:
   - `lstat`; absent gives `null`;
   - a symlink or a non-regular file is a `Refusal`, `request.txt: <reason>`;
   - it is decoded as fatal UTF-8, and invalid UTF-8 is a `Refusal`.

   `validateScript` then judges the string:
   - **empty:** a root error, `request.txt is empty`;
   - **longer than 20 000 code points:** a root error, `request.txt is longer than 20000 code points`, with that limit;
   - **`null` with at least one quote item:** one root error, `request.txt is missing`;
   - **`null` with no quote item:** fine.

   The longest eval prompt is 871 code points.

4. **The error shape.** A failing quote is a `resolveData` error, `{index, id, message: "quote does not occur in request.txt"}`. It maps to `data[i]` with `limit: null`, like the other data errors, so no mapping change is needed. The check runs after `quoteHolds` holds for that item.
5. **The hash.**
   - The check snapshot adds, for a report only, the `request.txt` bytes that stage 1 judged. When there is no file it adds a fixed "absent" marker.
   - `render`'s `checkedProject` recomputes it from the bytes it validated.
   - Stage 9 (`hashRule`) and `render`'s `stillChecked` call `projectHash` without the judged bytes. There, `projectHash` reads `request.txt` itself through `readHashed`, as it does for tables. A symlink or a non-regular file is a refusal there, not the "absent" marker.
   - An explainer never reads the file.
6. **Docs** (`report-kit.md`):
   - **Step 1:** "Save the user's request text exactly as written to `request.txt` in the project. If several messages carry material, save them all, in order. After them, add the text of any non-table attachment under a line `附件 <name>：`."
   - **"The project":** "Write only `script.json` and `request.txt`."
   - **"The script":**
     - "A `quote` is copied from `request.txt` character for character."
     - "A figure the kit can compute from given items is a `derive`. A figure the user did not give is left out; never write a quote for a figure you computed."
     - "A change the user states (同比增长18%, 提高5个百分点) is its own quoted `value` item. `compare` is only for a change the kit derives from two given figures."
     - "Start a quote at the start of a number, not after a range dash: quote 「7-9月销售额300万元」 whole, not 「9月销售额300万元」."

   `tests/test_remotion_image.py` gets new pins for these three points. Its existing step and rule pins stay.

7. **`kit new` does not copy `request.txt`.** A copied example request would hold the example's figures, such as 「去年同期销售额1068万元」, and stale text would let leftover example quotes pass. A missing file surfaces at the first validating command, `voice` at step 4, as `request.txt is missing`.

## Risks / Trade-offs

- The model can still write an invented sentence into `request.txt`. The check stops misattribution, not forgery. The eval oracle catches the rest.
- Existing report projects without `request.txt` fail until it is added. They are sandbox-local and short-lived.
- A model that omits part of a long request can make real quotes fail. The error tells it to copy the text exactly.
- A list written with `，` between three-digit numbers, such as 「630，250，180万元」, normalizes as one grouped number, as the quote rule already reads it. A quote of one member, 「180万元」, then fails. The model can quote the list whole. Chinese lists usually use 「、」, which is not affected.
- A number written right after another number and a space, as in 「Q3 1260万元」, has a grouping tail before it, as the quote rule reads it. So 「1260万元」 fails there, and so does 「1 260万元」 → 「260万元」. The model quotes the surrounding words instead.
- A match may span a line break inside the request: 「目标12\n60万元」 yields 「1260万元」. This is coincidental, and it is left to the eval oracle.

## Migration Plan

None.
