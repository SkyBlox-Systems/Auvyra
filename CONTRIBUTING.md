# Contributing to Auvyra

Thanks for helping. Contributions of every size are welcome.

## Getting set up

Follow **Local development** in the [README](README.md). You need Node.js 22.19 or newer and Docker for a local database.

## Making a change

1. For anything substantial, open an issue first to agree on the approach.
2. Create a branch from `main`.
3. Make your change, with tests.
4. Run the checks:

   ```bash
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm build
   ```

5. If you changed anything a visitor or a team member can see, run the browser tests too. They need a production build and one database:

   ```bash
   pnpm build
   cd e2e
   E2E_ENGINE=sqlite pnpm exec playwright test
   ```

   `E2E_ENGINE` can be `mongodb`, `postgresql`, `mysql`, `mariadb` or `sqlite`. For every engine but SQLite, point it at a throwaway database with `E2E_MONGODB_URL`, `E2E_POSTGRES_URL`, `E2E_MYSQL_URL` or `E2E_MARIADB_URL`. The database name must contain `e2e`, because the tests empty it.

6. Add a line to [CHANGELOG.md](CHANGELOG.md) for anything a station owner would notice.
7. Open a pull request using the template.

## Project rules

- **Be honest about status.** Do not describe a feature as working until it does. Unfinished work is marked as planned in the product and the docs. The feature list on [auvyra.org](https://auvyra.org) is kept to the same rule.
- **Keep secrets safe.** API keys and connection strings stay on the server and out of logs and error messages.
- **Go through repositories.** Application code never imports a database driver.
- **Adapters earn their status.** A database engine is advertised as supported only after it passes the full contract suite in `packages/database/src/repositories/contract-suite.ts`.
- **Update the docs** in the same pull request as behavior changes.

## Adding a database adapter

See [Creating an Adapter](https://docs.auvyra.org/developers/creating-an-adapter) in the docs.

## Commit messages

Write a short, imperative summary, such as "Add PostgreSQL user repository".

## Licensing

By contributing, you agree that your contributions are licensed under the [Auvyra License](LICENSE). You keep the copyright in your work. See the [trademark and copyright rules](TRADEMARKS.md).
