# Security policy

## Supported versions

Security fixes go into the latest release. The previous major also gets them for 6 months after the next major ships. See the [support policy](docs/SUPPORT.md).

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Use GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. Include:

- what the problem is and what an attacker could do with it,
- steps or a snippet that reproduces it,
- the version or commit you tested.

You should get a reply within seven days. Once a fix is released, the report will be credited to you unless you ask otherwise.

## Notes for integrators

- Cell values are rendered as text. If you supply a custom `cellRenderer` that injects HTML, sanitising that HTML is your responsibility.
- CSV export can prefix formula-like cells to prevent CSV injection. Turn on the `sanitizeFormulas` option when exporting data that users typed.
- Formulas are evaluated by the grid's own parser. They never reach `eval` or `Function`.
