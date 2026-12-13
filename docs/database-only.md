## Database-only saves and Markdown backups

Use `--database-only` with a persistent PGlite or PostgreSQL database to skip the Markdown disk mirror. Existing folder libraries keep their original behavior. Stop the server before importing. Keep the original library until you have checked the imported books and a backup.

From the project root after installing dependencies and building the web app, run these commands in PowerShell. Replace the first path with your existing StoryForge library. Use separate locations for the source, database and empty runtime folder.

```powershell
$source = 'D:\Books'
$db = "pglite:$env:LOCALAPPDATA\StoryForgeDB"
$runtime = "$env:LOCALAPPDATA\StoryForgeRuntime"
node apps/server/src/main.mjs db import "$source" --database "$db"
# Review the dry run. Import once into a fresh database.
node apps/server/src/main.mjs db import "$source" --write --database "$db"
# Use this launch command each time, with the same database and runtime paths.
node apps/server/src/main.mjs serve --database "$db" --database-only --library "$runtime" --open
```

The database holds the current documents. The original folder stays unchanged. Keep the database on local storage and run one server per library. The working copy, including assets and session history, takes RAM. The runtime folder holds the lock and database marker. Search uses temporary SQLite files. Editing the old Markdown files does not update the database.

For one book, choose **Back up book** and unzip the download to get the Markdown files and assets. Include receipts if needed. For the entire library, stop the server and export to a new or empty folder using the same database URL.

```powershell
node apps/server/src/main.mjs db export "$HOME\StoryForge-Backup" --database "$db"
```

A Markdown export preserves the library documents. Keep a separate database backup for database history and other database-only records.
