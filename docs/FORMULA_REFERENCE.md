# Formula Reference

Cobalt Grid ships a zero-dependency, Excel-compatible `FormulaEngine` with **206 built-in functions**, A1-style references, ranges, whole column and row references, sheet-qualified references, `OFFSET` and `INDIRECT`, array constants, relative reference shifting for fill handles, dependency tracking, circular reference detection and memoised evaluation.

Formulas start with `=`. Anything else is returned as plain text.

## References

You type references as `A1` text. The default in the React grid and the custom element is stable references: each reference is bound to a row key and a column key when the formula is entered, so a formula gives the same result unsorted, sorted, filtered and paged. Insert and delete rows, or move and hide columns, and it still points at the same records.

| Form | Meaning |
| --- | --- |
| `A1` | Relative. Shifts when filled or copied. |
| `$A$1`, `$A1`, `A$1` | Absolute in the column, the row or both. Stays fixed when filled. |
| `A1:B5` | A range. Binds its two corners and includes every record between them in the underlying data order. |

- When you type a formula, `A` is the first visible column and row `1` is the first visible record. Group headers, detail panels and loading rows take no number. Rows loaded from your data count in data order and columns in definition order.
- The stored form is `[row|column]`, for example `=[r2|qty]*2`. The grid shows `A1` text for the current view. A record that is off screen stays in the stored form.
- A reference to a removed row or column gives `#REF!`, and so does a range with a missing corner.
- A reference past the last row gives `#REF!`. The end of a range past the last row is clamped to the last row.
- Set `formulaReferences="positional"` on the React grid to read `A1` as the first visible cell each time instead. The default is `"stable"`. The custom element always uses stable references.

## Operators

Listed from highest to lowest precedence.

| Operator | Meaning | Notes |
| --- | --- | --- |
| `-` `+` (prefix) | Negation, unary plus | Binds tighter than `^`, so `=-2^2` is 4 |
| `%` (postfix) | Percent | `=50%` is 0.5, `=(1+1)%` is 0.02, can be chained |
| `^` | Exponent | Left associative, so `=2^3^2` is 64 |
| `*` `/` | Multiply, divide | Division by zero gives `#DIV/0!` |
| `+` `-` | Add, subtract | |
| `&` | Text concatenation | Numbers print with up to 15 digits, booleans as `TRUE` and `FALSE` |
| `=` `<>` `!=` `<` `<=` `>` `>=` | Comparison | Numbers sort before text, text before logicals; text compares case-insensitively. Numbers compare at 15 significant digits, so `=0.1+0.2=0.3` is `TRUE` |

Arithmetic and comparison operators work element-wise on ranges and array constants, so `=SUMPRODUCT((A1:A9>5)*B1:B9)` works as in Excel. A 1-row or 1-column operand broadcasts across the other operand.

## Literals

| Literal | Examples |
| --- | --- |
| Numbers | `42`, `3.14`, `.5`, `1e3`, `1.5E-2` |
| Text | `"hello"`, with a doubled quote for an embedded quote: `"say ""hi"""` |
| Logicals | `TRUE`, `FALSE`, `TRUE()`, `FALSE()` |
| Errors | `#N/A`, `#DIV/0!`, `#VALUE!`, `#REF!`, `#NAME?`, `#NUM!`, `#NULL!` |
| Array constants | `{1,2,3}` for a row, `{1,2;3,4}` for a 2 by 2 block (`;` starts a new row) |

Function names are case-insensitive. Arguments may be left empty, as in `=IF(A1,,5)`.

## References

| Syntax | Meaning |
| --- | --- |
| `A1` | Relative reference |
| `$A$1` | Absolute column and row |
| `$A1`, `A$1` | Mixed reference |
| `A1:C3` | Rectangular range; corners may be given in any order |
| `A:A`, `$A:C` | Whole columns |
| `1:1`, `$2:5` | Whole rows |
| `Sheet2!A1`, `Sheet2!A1:B2` | Cell or range on another sheet |
| `'My Sheet'!A1` | Sheet name with spaces or punctuation; write a quote inside the name twice, as in `'It''s'!A1` |

Ranges keep their two-dimensional shape when passed to lookup functions such as `VLOOKUP`, `INDEX` and `XLOOKUP`. Aggregates such as `SUM` flatten them.

`shiftFormulaReferences(formula, dRow, dCol)` moves relative references, including the ends of whole column and whole row references, and leaves `$` parts alone. It skips text literals, sheet names, numbers such as `1E3` and function names such as `LOG10(`. A shifted reference is clamped at row 1 and column A.

### Whole columns and whole rows

A whole column or row reference is cut to the provider's used range, which the provider reports with the optional `getUsedRange()` method. It returns `{ rows, cols }`, counted from A1. The engine never reads the empty cells beyond it. `=SUM(A:A)` on a grid with 200 rows reads 200 cells, and `=ROWS(A:A)` is 200, not 1048576. A column or row outside the used range gives a single empty cell.

A provider without `getUsedRange` gives `#REF!` for these references. Columns past `XFD` and rows past 1048576 give `#REF!`. A formula that sums its own column is a circular reference, as in Excel.

### Other sheets

`Sheet2!A1` asks the provider for a sheet through the optional `resolveSheet(name)` method. It receives the name as written, without quotes, and returns a `FormulaCellProvider` for that sheet, or `null`. The engine calls the `resolveSheet` of the provider passed to `evaluate`, including for formulas that sit on other sheets. References inside a formula on another sheet, such as `=A1` on `Sheet2`, read that sheet. Return the same object for the same sheet every time, because memoisation and cycle detection are keyed on it. A provider without `resolveSheet`, or a name it does not know, gives `#REF!`. Sheet names are not case-sensitive in dependency keys, so use one spelling per sheet.

### OFFSET and INDIRECT

| Function | Signature | Description |
| --- | --- | --- |
| OFFSET | `OFFSET(reference, rows, cols, [height], [width])` | The cell or range moved by `rows` and `cols`, optionally resized |
| INDIRECT | `INDIRECT(text, [a1])` | The cell or range named by `text`, such as `"B"&A1` or `"Sheet2!A1:B3"` |

The engine evaluates these two itself, so they are not counted in the function total and `getRegisteredFunctions` does not list them. Calling `registerFunction` with one of these names replaces the engine version.

- They return values, not references. `SUM(OFFSET(A1,1,0,3,1))` works. `ROW(OFFSET(A1,1,0))` does not, and `OFFSET(...):B5` is not a range.
- `OFFSET` needs a literal reference as its first argument. A height or width below 1, or a result outside the grid, gives `#REF!`.
- `INDIRECT` supports A1 style only. R1C1 is not supported: `INDIRECT("R1C1",FALSE)` gives `#REF!`. Named ranges are not supported either, and text that is not a cell or range gives `#REF!`.
- Both are volatile. Their targets are known only while evaluating, so they cannot be listed as dependencies. See dependency tracking below.
- Cycles are found while evaluating, so `=INDIRECT("A1")` in `A1` gives `#CIRC!`.

### Dependency tracking

`extractDependencies` lists single cells and the cells of explicit ranges as `row:col` keys. References to another sheet carry the lower case sheet name as a prefix, as in `sheet2!0:0`. It does not list whole column and whole row references. Read those with `extractWholeReferences`. `isVolatile(formula)` is true when a formula calls `OFFSET` or `INDIRECT`.

`updateDependencies` records all three kinds. `getAffectedCells(row, col, [sheet])` returns the formulas that depend on a cell: direct and indirect dependents, formulas whose whole column or row reference covers it, and every volatile formula. Pass `sheet` when the changed cell is on another sheet.

### Number comparison

Excel compares numbers at 15 significant digits, and so does the engine. This applies to `=`, `<>`, `!=`, `<`, `<=`, `>` and `>=`, and to exact match lookups: `VLOOKUP` and `HLOOKUP` with exact matching, `MATCH` with type 0, and `XMATCH` and `XLOOKUP` with match mode 0. Arithmetic is not changed, so `=(0.1+0.2)-0.3` still shows the floating point residue. Approximate lookups, `SWITCH`, `COUNTIF` and the criteria family, sorting and `MAX` and `MIN` compare exactly.

## Value rules

| Situation | Behaviour |
| --- | --- |
| Empty cell in arithmetic | Treated as 0 |
| Empty cell in `&` | Treated as an empty string |
| Empty cell in a comparison | Takes the type of the other operand |
| Boolean in arithmetic | `TRUE` is 1, `FALSE` is 0 |
| Numeric text in arithmetic | `"5"+1` is 6; non-numeric text gives `#VALUE!` |
| Text and logicals inside ranges | Ignored by `SUM`, `AVERAGE`, `MIN`, `MAX` and similar |
| Direct text or logical arguments | Coerced, so `SUM(1,"2",TRUE)` is 4 and `SUM("abc")` is `#VALUE!` |
| Single cell reference | Behaves like a range, so text in it is ignored by `SUM` |
| Dates | Excel serial numbers (1900 system, serial 60 is the historic 1900-02-29) |
| Date inputs | Serials, ISO strings such as `2024-03-05` or `2024-03-05T10:30:00`, `m/d/yyyy`, `Mar 5, 2024`, and JS `Date` objects (read in UTC) |

## Error codes

| Code | Meaning |
| --- | --- |
| `#DIV/0!` | Division by zero, or an empty statistical set |
| `#VALUE!` | Wrong argument type or argument count |
| `#REF!` | Invalid reference, such as a column index outside a table |
| `#NAME?` | Unknown function or name |
| `#N/A` | Value not available, such as a failed lookup |
| `#NUM!` | Invalid number, such as `SQRT(-1)` or an overflow |
| `#NULL!` | Reserved for the null error literal |
| `#CIRC!` | Circular reference |
| `#ERROR!` | Syntax error or unexpected failure |

Errors propagate through operators and functions. The functions that inspect errors (`IFERROR`, `IFNA`, `ISERROR`, `ISERR`, `ISNA`, `ERROR.TYPE`, `TYPE`) and the counting and criteria functions (`COUNT`, `COUNTA`, `COUNTBLANK`, `COUNTIF`, `SUMIF` and the rest of that family) receive them instead.

## Lazy evaluation

`IF`, `IFS`, `IFERROR`, `IFNA`, `SWITCH` and `CHOOSE` evaluate only the branches they need, so a failing or expensive branch that is not selected costs nothing. `AND` and `OR` evaluate every argument, as Excel does. Calling `registerFunction` with one of these names replaces the lazy version with your ordinary function.

## Criteria

`COUNTIF`, `COUNTIFS`, `SUMIF`, `SUMIFS`, `AVERAGEIF`, `AVERAGEIFS`, `MINIFS` and `MAXIFS` accept:

| Criteria | Matches |
| --- | --- |
| `5`, `"5"`, `"=5"` | Cells equal to 5 |
| `">=5"`, `"<10"`, `"<>5"` | Numeric comparison |
| `"apple"` | Case-insensitive text equality |
| `"ap*"` | Any text starting with `ap` |
| `"?at"` | Any three-letter text ending in `at` |
| `"~*"` | A literal asterisk (`~` escapes `*`, `?` and `~`) |
| `"<>x"`, `"<>a*"` | Everything that does not match |
| `""` or `"="` | Empty cells |
| `"<>"` | Non-empty cells |
| `TRUE`, `FALSE` | Logical cells |

## Evaluation passes and memoisation

Each call to `evaluate` memoises formula cells it visits, so shared dependencies are computed once and a fan-out of dependent formulas runs in linear time. This memo is dropped when the call returns, so results are always current.

For rendering many cells from one consistent snapshot you can opt in to a longer lived memo:

```ts
fe.beginPass();           // memoise across evaluate() calls
fe.evaluate('=B1', provider, { row: 0, col: 1 });
fe.invalidate();          // call when data changes during a pass
fe.endPass();             // drop the memo
```

## Custom functions

```ts
import { FormulaEngine } from '@cobalt-grid/core';

const fe = new FormulaEngine();
fe.registerFunction('CAGR', ([begin, end, years]) => {
  return Math.pow(Number(end) / Number(begin), 1 / Number(years)) - 1;
});
```

Custom functions receive evaluated arguments. An optional second argument carries `refs` (reference bounds per argument) and `origin` (the cell being evaluated). Errors in arguments are propagated before a custom function is called.

## Functions

### Math and trigonometry

| Function | Signature | Description |
| --- | --- | --- |
| `ABS` | `ABS(number)` | Absolute value |
| `ACOS` | `ACOS(number)` | Arccosine in radians |
| `ACOSH` | `ACOSH(number)` | Inverse hyperbolic cosine |
| `ASIN` | `ASIN(number)` | Arcsine in radians |
| `ASINH` | `ASINH(number)` | Inverse hyperbolic sine |
| `ATAN` | `ATAN(number)` | Arctangent in radians |
| `ATAN2` | `ATAN2(x, y)` | Arctangent of the point (x, y) |
| `ATANH` | `ATANH(number)` | Inverse hyperbolic tangent |
| `CEIL` | `CEIL(number, [significance])` | Alias of `CEILING` |
| `CEILING` | `CEILING(number, [significance])` | Round up to a multiple of significance |
| `COMBIN` | `COMBIN(n, k)` | Number of combinations |
| `COS` | `COS(number)` | Cosine |
| `COSH` | `COSH(number)` | Hyperbolic cosine |
| `DEGREES` | `DEGREES(radians)` | Convert radians to degrees |
| `EVEN` | `EVEN(number)` | Round away from zero to the next even integer |
| `EXP` | `EXP(number)` | e raised to a power |
| `FACT` | `FACT(number)` | Factorial |
| `FACTDOUBLE` | `FACTDOUBLE(number)` | Double factorial |
| `FLOOR` | `FLOOR(number, [significance])` | Round down to a multiple of significance |
| `GCD` | `GCD(n1, [n2], ...)` | Greatest common divisor |
| `INT` | `INT(number)` | Round down to an integer |
| `LCM` | `LCM(n1, [n2], ...)` | Least common multiple |
| `LN` | `LN(number)` | Natural logarithm |
| `LOG` | `LOG(number, [base])` | Logarithm, base 10 by default |
| `LOG10` | `LOG10(number)` | Base 10 logarithm |
| `MOD` | `MOD(number, divisor)` | Remainder with the sign of the divisor |
| `MROUND` | `MROUND(number, multiple)` | Round to the nearest multiple |
| `ODD` | `ODD(number)` | Round away from zero to the next odd integer |
| `PERMUT` | `PERMUT(n, k)` | Number of permutations |
| `PI` | `PI()` | The constant pi |
| `POWER` | `POWER(number, power)` | Raise to a power |
| `PRODUCT` | `PRODUCT(n1, [n2], ...)` | Multiply numbers |
| `QUOTIENT` | `QUOTIENT(numerator, denominator)` | Integer part of a division |
| `RADIANS` | `RADIANS(degrees)` | Convert degrees to radians |
| `RAND` | `RAND()` | Random number from 0 up to 1 |
| `RANDBETWEEN` | `RANDBETWEEN(bottom, top)` | Random integer in a range |
| `ROUND` | `ROUND(number, [digits])` | Round half away from zero |
| `ROUNDDOWN` | `ROUNDDOWN(number, [digits])` | Round toward zero |
| `ROUNDUP` | `ROUNDUP(number, [digits])` | Round away from zero |
| `SIGN` | `SIGN(number)` | Sign as -1, 0 or 1 |
| `SIN` | `SIN(number)` | Sine |
| `SINH` | `SINH(number)` | Hyperbolic sine |
| `SQRT` | `SQRT(number)` | Square root |
| `SQRTPI` | `SQRTPI(number)` | Square root of number times pi |
| `SUM` | `SUM(n1, [n2], ...)` | Add numbers |
| `SUMIF` | `SUMIF(range, criteria, [sum_range])` | Add cells that meet a condition. `sum_range` is read from its top-left cell in the shape of `range` |
| `SUMIFS` | `SUMIFS(sum_range, range1, criteria1, ...)` | Add cells that meet several conditions |
| `SUMPRODUCT` | `SUMPRODUCT(array1, [array2], ...)` | Sum of products of matching elements |
| `SUMSQ` | `SUMSQ(n1, [n2], ...)` | Sum of squares |
| `TAN` | `TAN(number)` | Tangent |
| `TANH` | `TANH(number)` | Hyperbolic tangent |
| `TRUNC` | `TRUNC(number, [digits])` | Truncate to a number of digits |

### Statistical

| Function | Signature | Description |
| --- | --- | --- |
| `AVEDEV` | `AVEDEV(n1, [n2], ...)` | Mean absolute deviation |
| `AVERAGE` | `AVERAGE(n1, [n2], ...)` | Arithmetic mean |
| `AVERAGEA` | `AVERAGEA(v1, [v2], ...)` | Mean counting text as 0 and TRUE as 1 |
| `AVERAGEIF` | `AVERAGEIF(range, criteria, [average_range])` | Mean of cells that meet a condition |
| `AVERAGEIFS` | `AVERAGEIFS(average_range, range1, criteria1, ...)` | Mean of cells that meet several conditions |
| `AVG` | `AVG(n1, [n2], ...)` | Alias of `AVERAGE` |
| `CORREL` | `CORREL(array1, array2)` | Correlation coefficient |
| `COUNT` | `COUNT(v1, [v2], ...)` | Count numbers |
| `COUNTA` | `COUNTA(v1, [v2], ...)` | Count non-empty cells |
| `COUNTBLANK` | `COUNTBLANK(range)` | Count empty cells |
| `COUNTIF` | `COUNTIF(range, criteria)` | Count cells that meet a condition |
| `COUNTIFS` | `COUNTIFS(range1, criteria1, ...)` | Count cells that meet several conditions |
| `COVAR` | `COVAR(array1, array2)` | Population covariance |
| `COVARIANCE.P` | `COVARIANCE.P(array1, array2)` | Population covariance |
| `COVARIANCE.S` | `COVARIANCE.S(array1, array2)` | Sample covariance |
| `DEVSQ` | `DEVSQ(n1, [n2], ...)` | Sum of squared deviations from the mean |
| `FORECAST` | `FORECAST(x, known_ys, known_xs)` | Predict a value on the regression line |
| `FORECAST.LINEAR` | `FORECAST.LINEAR(x, known_ys, known_xs)` | Same as `FORECAST` |
| `GEOMEAN` | `GEOMEAN(n1, [n2], ...)` | Geometric mean |
| `HARMEAN` | `HARMEAN(n1, [n2], ...)` | Harmonic mean |
| `INTERCEPT` | `INTERCEPT(known_ys, known_xs)` | Regression line intercept |
| `LARGE` | `LARGE(array, k)` | k-th largest value. `k` is truncated, and below 1 is `#NUM!` |
| `MAX` | `MAX(n1, [n2], ...)` | Largest number |
| `MAXA` | `MAXA(v1, [v2], ...)` | Largest value counting text as 0 and TRUE as 1 |
| `MAXIFS` | `MAXIFS(max_range, range1, criteria1, ...)` | Largest value that meets conditions |
| `MEDIAN` | `MEDIAN(n1, [n2], ...)` | Median |
| `MIN` | `MIN(n1, [n2], ...)` | Smallest number |
| `MINA` | `MINA(v1, [v2], ...)` | Smallest value counting text as 0 and TRUE as 1 |
| `MINIFS` | `MINIFS(min_range, range1, criteria1, ...)` | Smallest value that meets conditions |
| `MODE` | `MODE(n1, [n2], ...)` | Most frequent number |
| `MODE.SNGL` | `MODE.SNGL(n1, [n2], ...)` | Most frequent number |
| `PERCENTILE` | `PERCENTILE(array, k)` | k-th percentile, k from 0 to 1 |
| `PERCENTILE.INC` | `PERCENTILE.INC(array, k)` | Inclusive percentile |
| `QUARTILE` | `QUARTILE(array, quart)` | Quartile 0 to 4 |
| `QUARTILE.INC` | `QUARTILE.INC(array, quart)` | Inclusive quartile |
| `RANK` | `RANK(number, ref, [order])` | Rank within a list, descending by default |
| `RANK.EQ` | `RANK.EQ(number, ref, [order])` | Same as `RANK` |
| `RSQ` | `RSQ(known_ys, known_xs)` | Squared correlation coefficient |
| `SLOPE` | `SLOPE(known_ys, known_xs)` | Regression line slope |
| `SMALL` | `SMALL(array, k)` | k-th smallest value |
| `STDEV` | `STDEV(n1, [n2], ...)` | Sample standard deviation |
| `STDEV.P` | `STDEV.P(n1, [n2], ...)` | Population standard deviation |
| `STDEV.S` | `STDEV.S(n1, [n2], ...)` | Sample standard deviation |
| `STDEVP` | `STDEVP(n1, [n2], ...)` | Population standard deviation |
| `VAR` | `VAR(n1, [n2], ...)` | Sample variance |
| `VAR.P` | `VAR.P(n1, [n2], ...)` | Population variance |
| `VAR.S` | `VAR.S(n1, [n2], ...)` | Sample variance |
| `VARP` | `VARP(n1, [n2], ...)` | Population variance |

### Logical

| Function | Signature | Description |
| --- | --- | --- |
| `AND` | `AND(l1, [l2], ...)` | True when every argument is true |
| `FALSE` | `FALSE()` | The logical value false |
| `IF` | `IF(test, [if_true], [if_false])` | Pick one of two results; only the chosen branch is evaluated |
| `IFERROR` | `IFERROR(value, if_error)` | Fallback when the value is any error |
| `IFNA` | `IFNA(value, if_na)` | Fallback when the value is `#N/A` |
| `IFS` | `IFS(test1, value1, ...)` | First value whose test is true, otherwise `#N/A` |
| `NOT` | `NOT(logical)` | Reverse a logical value |
| `OR` | `OR(l1, [l2], ...)` | True when any argument is true |
| `SWITCH` | `SWITCH(expr, value1, result1, ..., [default])` | Match a value against a list |
| `TRUE` | `TRUE()` | The logical value true |
| `XOR` | `XOR(l1, [l2], ...)` | True when an odd number of arguments are true |

### Text

| Function | Signature | Description |
| --- | --- | --- |
| `CHAR` | `CHAR(number)` | Character for a code from 1 to 255. 128 to 159 follow Windows-1252 (128 is the euro sign), 160 to 255 follow Latin-1 |
| `CLEAN` | `CLEAN(text)` | Remove control characters |
| `CODE` | `CODE(text)` | Code of the first character. The inverse of `CHAR`, so the euro sign is 128 |
| `CONCAT` | `CONCAT(t1, [t2], ...)` | Join text, including ranges |
| `CONCATENATE` | `CONCATENATE(t1, [t2], ...)` | Join text |
| `DOLLAR` | `DOLLAR(number, [decimals])` | Format as currency text; negatives in parentheses |
| `EXACT` | `EXACT(text1, text2)` | Case-sensitive comparison |
| `FIND` | `FIND(find, within, [start])` | Case-sensitive position of text |
| `FIXED` | `FIXED(number, [decimals], [no_commas])` | Format a number with fixed decimals |
| `LEFT` | `LEFT(text, [count])` | Leading characters |
| `LEN` | `LEN(text)` | Length of text |
| `LOWER` | `LOWER(text)` | Lower case |
| `MID` | `MID(text, start, count)` | Characters from the middle |
| `N` | `N(value)` | Convert a value to a number |
| `NUMBERVALUE` | `NUMBERVALUE(text, [decimal], [group])` | Parse text with custom separators |
| `PROPER` | `PROPER(text)` | Capitalise each word |
| `REPLACE` | `REPLACE(text, start, count, new_text)` | Replace characters by position |
| `REPT` | `REPT(text, times)` | Repeat text |
| `RIGHT` | `RIGHT(text, [count])` | Trailing characters |
| `SEARCH` | `SEARCH(find, within, [start])` | Case-insensitive position, with wildcards |
| `SUBSTITUTE` | `SUBSTITUTE(text, old, new, [instance])` | Replace matching text |
| `T` | `T(value)` | Return text, or empty text for other types |
| `TEXT` | `TEXT(value, format)` | Format with a number or date code |
| `TEXTAFTER` | `TEXTAFTER(text, delimiter, [instance], [match_mode], [match_end], [if_not_found])` | Text after a delimiter |
| `TEXTBEFORE` | `TEXTBEFORE(text, delimiter, [instance], [match_mode], [match_end], [if_not_found])` | Text before a delimiter |
| `TEXTJOIN` | `TEXTJOIN(delimiter, ignore_empty, t1, ...)` | Join text with a delimiter |
| `TRIM` | `TRIM(text)` | Remove extra spaces |
| `UNICHAR` | `UNICHAR(number)` | Character for a Unicode code point |
| `UNICODE` | `UNICODE(text)` | Code point of the first character |
| `UPPER` | `UPPER(text)` | Upper case |
| `VALUE` | `VALUE(text)` | Parse a number, percent, currency, date or time |

`TEXT` format codes: `0`, `#`, `?` digit placeholders, `,` thousands separator, `.` decimal point, `%`, `E+00` scientific notation, quoted literals, `;` sections for positive, negative, zero and text, and `@` for text. Date and time codes are `yyyy`, `yy`, `mmmm`, `mmm`, `mm`, `m`, `dddd`, `ddd`, `dd`, `d`, `hh`, `h`, `ss`, `s`, `AM/PM`, `A/P` and elapsed `[h]`, `[m]`, `[s]`.

### Date and time

| Function | Signature | Description |
| --- | --- | --- |
| `DATE` | `DATE(year, month, day)` | Serial for a date; overflowing months and days roll over |
| `DATEDIF` | `DATEDIF(start, end, [unit])` | Difference in `Y`, `M`, `D`, `MD`, `YM` or `YD` |
| `DATEVALUE` | `DATEVALUE(text)` | Serial for a date in text |
| `DAY` | `DAY(date)` | Day of the month |
| `DAYS` | `DAYS(end, start)` | Days between two dates |
| `DAYS360` | `DAYS360(start, end, [european])` | Days on a 360-day year |
| `EDATE` | `EDATE(start, months)` | Date a number of months away. A result before serial 1 is `#NUM!` |
| `EOMONTH` | `EOMONTH(start, months)` | Last day of a month. February 1900 has 29 days, as in Excel |
| `HOUR` | `HOUR(time)` | Hour 0 to 23 |
| `ISOWEEKNUM` | `ISOWEEKNUM(date)` | ISO 8601 week number |
| `MINUTE` | `MINUTE(time)` | Minute 0 to 59 |
| `MONTH` | `MONTH(date)` | Month 1 to 12 |
| `NETWORKDAYS` | `NETWORKDAYS(start, end, [holidays])` | Working days between two dates |
| `NOW` | `NOW()` | Current date and time as a serial |
| `SECOND` | `SECOND(time)` | Second 0 to 59 |
| `TIME` | `TIME(hour, minute, second)` | Serial fraction for a time |
| `TIMEVALUE` | `TIMEVALUE(text)` | Serial fraction for a time in text |
| `TODAY` | `TODAY()` | Current date as a serial |
| `WEEKDAY` | `WEEKDAY(date, [type])` | Day of the week; types 1, 2, 3, 11 to 17 |
| `WEEKNUM` | `WEEKNUM(date, [type])` | Week of the year; types 1, 2, 11 to 17, 21 |
| `WORKDAY` | `WORKDAY(start, days, [holidays])` | Date a number of working days away |
| `YEAR` | `YEAR(date)` | Year |
| `YEARFRAC` | `YEARFRAC(start, end, [basis])` | Year fraction; basis 0 to 4 |

### Lookup and reference

| Function | Signature | Description |
| --- | --- | --- |
| `ADDRESS` | `ADDRESS(row, column, [abs])` | Reference as text, such as `$B$3` |
| `CHOOSE` | `CHOOSE(index, v1, [v2], ...)` | Pick a value by position; unused values are not evaluated |
| `COLUMN` | `COLUMN([reference])` | Column number of a reference or the current cell |
| `COLUMNS` | `COLUMNS(array)` | Number of columns |
| `HLOOKUP` | `HLOOKUP(value, table, row, [approximate])` | Look up across the top row |
| `INDEX` | `INDEX(array, row, [column])` | Value at a position; row or column 0 returns a whole line |
| `LOOKUP` | `LOOKUP(value, lookup_vector, [result_vector])` | Approximate match in a sorted vector |
| `MATCH` | `MATCH(value, array, [type])` | Position of a value; type 1, 0 or -1 |
| `ROW` | `ROW([reference])` | Row number of a reference or the current cell |
| `ROWS` | `ROWS(array)` | Number of rows |
| `VLOOKUP` | `VLOOKUP(value, table, column, [approximate])` | Look up down the first column |
| `XLOOKUP` | `XLOOKUP(value, lookup, return, [if_not_found], [match_mode], [search_mode])` | Flexible lookup returning a value, row or column |
| `XMATCH` | `XMATCH(value, array, [match_mode], [search_mode])` | Position of a value with match and search modes |

`VLOOKUP`, `HLOOKUP` and `MATCH` default to approximate matching, as in Excel, and pick the largest value not above the lookup value. Exact mode accepts wildcards in text. `XLOOKUP` match modes are 0 exact, -1 next smaller, 1 next larger and 2 wildcard; search mode -1 scans from the end.

### Information

| Function | Signature | Description |
| --- | --- | --- |
| `ERROR.TYPE` | `ERROR.TYPE(error)` | Number for an error code, `#N/A` for non-errors |
| `ISBLANK` | `ISBLANK(value)` | True for an empty cell |
| `ISERR` | `ISERR(value)` | True for any error except `#N/A` |
| `ISERROR` | `ISERROR(value)` | True for any error |
| `ISEVEN` | `ISEVEN(number)` | True for an even number |
| `ISLOGICAL` | `ISLOGICAL(value)` | True for TRUE or FALSE |
| `ISNA` | `ISNA(value)` | True for `#N/A` |
| `ISNONTEXT` | `ISNONTEXT(value)` | True when the value is not text |
| `ISNUMBER` | `ISNUMBER(value)` | True for a number |
| `ISODD` | `ISODD(number)` | True for an odd number |
| `ISTEXT` | `ISTEXT(value)` | True for text |
| `NA` | `NA()` | The `#N/A` error |
| `TYPE` | `TYPE(value)` | 1 number, 2 text, 4 logical, 16 error, 64 array |

### Financial

| Function | Signature | Description |
| --- | --- | --- |
| `CUMIPMT` | `CUMIPMT(rate, nper, pv, start, end, type)` | Cumulative interest between two periods |
| `CUMPRINC` | `CUMPRINC(rate, nper, pv, start, end, type)` | Cumulative principal between two periods |
| `EFFECT` | `EFFECT(nominal_rate, periods)` | Effective annual rate |
| `FV` | `FV(rate, nper, pmt, [pv], [type])` | Future value |
| `IPMT` | `IPMT(rate, per, nper, pv, [fv], [type])` | Interest part of a payment |
| `IRR` | `IRR(values, [guess])` | Internal rate of return |
| `NOMINAL` | `NOMINAL(effect_rate, periods)` | Nominal annual rate |
| `NPER` | `NPER(rate, pmt, pv, [fv], [type])` | Number of periods |
| `NPV` | `NPV(rate, v1, [v2], ...)` | Net present value, first flow one period out |
| `PMT` | `PMT(rate, nper, pv, [fv], [type])` | Loan payment |
| `PPMT` | `PPMT(rate, per, nper, pv, [fv], [type])` | Principal part of a payment |
| `PV` | `PV(rate, nper, pmt, [fv], [type])` | Present value |
| `RATE` | `RATE(nper, pmt, pv, [fv], [type], [guess])` | Interest rate per period |
| `SLN` | `SLN(cost, salvage, life)` | Straight-line depreciation |
| `SYD` | `SYD(cost, salvage, life, per)` | Sum-of-years-digits depreciation |
