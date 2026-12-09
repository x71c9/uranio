# Testing

Unit tests of the `.uranio` client: the SQL builder, the atom clients and the
database clients. They run with the Node.js test runner (`node:test`) through
`tsx` and need no database.

## Commands

Run from `.uranio/`:

```bash
npm test                # all unit tests
npm run test:watch      # rerun on change
npm run test:coverage   # with a coverage report of src/
```

The release script of uranio (`scripts/version.sh`) runs them before every
release, together with the golden tests of `uranio generate` in the
repository root (`npm test` there).

## Layout

| Path | Covers |
|---|---|
| `tests/unit/sql/template.test.ts` | `SQL` tagged template and `SQLStatement` (MySQL and PostgreSQL placeholders) |
| `tests/unit/sql/builder.test.ts` | `select`, `insert`, `update`, `del`: where operators, root operators, RegExp, order, limit |
| `tests/unit/atom/mysql.test.ts`, `postgresql.test.ts`, `mongodb.test.ts` | `countAtoms` of each atom client |
| `tests/unit/atom/sql-methods.test.ts` | every other method of the MySQL and PostgreSQL atom clients |
| `tests/unit/atom/mongodb-methods.test.ts` | every other method of the MongoDB atom client, ObjectId conversion |
| `tests/unit/client/postgresql.test.ts` | named to positional parameters of the PostgreSQL client |
| `tests/unit/client/pool-release.test.ts` | pool connections released after failing queries |

## Known issues

Tests declared with the `todo` option describe the expected behavior where the
code is wrong today. The runner reports them as `todo` and they do not fail
the run; the option is removed when the code is fixed. Search for `todo:` in
`tests/unit` for the current list.

## Not covered

No test runs against a real MongoDB, MySQL or PostgreSQL server.
