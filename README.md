# Tiny Spreadsheet

A tiny spreadsheet evaluator for make.fun's "Build a tiny spreadsheet,
1 December 2026" bounty.

`main.ts` (Node 22, standard library only) reads every workbook under
`/input/<id>/workbook.txt` and writes one `values.txt` per workbook under
`/output/<id>/`: one line `<ref>\t<value>` for every formula cell.

It implements the contest's formula language from the SPEC: the full
precedence ladder (comparison, concatenation, additive, multiplicative,
left-associative power, postfix percent, prefix sign binding tighter than
power), coercions to number / text / boolean exactly as specified, the
functions SUM, AVERAGE, MIN, MAX, COUNT, IF, VLOOKUP, INDEX, MATCH,
CONCAT, LEFT, RIGHT, LEN, DATE, YEAR, MONTH and DAY, and circular
references detected over the reference graph (Kosaraju's algorithm) with
every cell on a cycle answering #CIRC!.

Verified locally: grade-local on the kit's practice set scores 1,000,000
(all ten instances 1,000 of 1,000 points), and the output matches the
kit's reference evaluator (sheet.mjs) on the practice set and on
30 randomly generated workbooks.
