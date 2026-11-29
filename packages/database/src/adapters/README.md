# Database adapters

| Engine | Status |
|---|---|
| `mongodb/` | Supported. Passes the contract suite. |
| `postgresql/` | Supported. Passes the contract suite. |
| `sql/` | MySQL, MariaDB and SQLite. Supported. Each passes the contract suite. |

`sql/` is one set of repositories over a small driver interface, so the three engines cannot drift apart. See [Creating an Adapter](https://docs.auvyra.org/developers/creating-an-adapter) in the docs.
