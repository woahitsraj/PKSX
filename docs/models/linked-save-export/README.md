# Linked-save Export model

`LinkedSaveExport.tla` is a TLA+ model of **Export** to an Android-linked emulator file and of its pending-recovery journal. This path writes the user's real emulator files. TLC checks every order of the steps below, so it finds races that unit tests do not reach.

Run it with:

```sh
pnpm check:export-model
```

It needs `java` 11 or later on `PATH` (or set `JAVA`). On the first run it downloads a pinned `tla2tools.jar` to `~/.cache/pksx-tla/`. It takes about 10 seconds. CI runs it in the Svelte checks job.

## When to run it

Run the check, and read this model again, when a change touches:

- `src/lib/pksx/linked-save-sources/index.ts`: `observe`, `export`, `loadExternal`, `recover`, `guardDelete`, `#run`, or `#inspect`.
- `android/app/src/main/java/com/pksx/app/LinkedSavesPlugin.java`: `source`, `inspect`, `accept`, `pending`, or `write`.
- The "Restore the emulator file first" guards: `guardLinkedDelete` in `src/lib/pksx/linked-save-sources/runtime.ts`, `confirmDelete` in `src/routes/saves/SavesGrid.svelte`, and `deleteBackup` in `src/lib/components/pksx/BackupBrowser.svelte`.
- How a rescan imports a linked document: `#scan` in `src/lib/pksx/linked-save-folders/runtime.svelte.ts`, `importLinkedSave`, and the `linkedDocumentId` match in `importSave` of `src/lib/pksx/saves/capacitor-storage.ts`.
- Any new code path that deletes a Save File or a Backup.

The script also looks for each mapped function by name. If a name is gone, it prints `MISSING` and fails. Then update the model and the table below, and the names in the script.

If a change alters what a function does, change the matching action so that it does the same: the same guard, the same writes, one action for each atomic step. Do not change the rules to make a check pass.

## Rules

| Rule                   | Meaning                                                                                                                                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PendingKeepsSaveFile` | While the source has a pending recovery, its Save File exists.                                                                                                                                                                                           |
| `PendingKeepsBackup`   | While the source has a pending recovery, its pre-export Backup exists, with the same owner and bytes.                                                                                                                                                    |
| `NoWriteWithoutBackup` | No Export or recovery opens the emulator file for write unless that Backup exists.                                                                                                                                                                       |
| `NoDuplicateSaveFile`  | A rescan never makes a second Save File for one linked document. No check can break it: `importSave` matches `linkedDocumentId` in the same step that it adds the Save File, and scans run one at a time.                                                |
| `SourceStaysUsable`    | The plugin does not reject a Save File because an older owner left a pending recovery. This is the harm of the first Codex finding on [Export linked Android saves to their source with conflict recovery](https://github.com/woahitsraj/PKSX/pull/488). |
| `TypeOK`               | Each variable has a value of the correct type.                                                                                                                                                                                                           |

## Checks

| Check                         | Expected | What it shows                                                                                                                                                                                                                                                                                                       |
| ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guarded`                     | holds    | All rules hold with the code on `main`, also when the source file vanishes (`SourceCanVanish`) and when the user asks for a delete while an Export runs (`DeleteRacesExport`).                                                                                                                                      |
| `reaches-pending-recovery`    | breaks   | An Export can leave a pending record, so the `guarded` pass is not vacuous.                                                                                                                                                                                                                                         |
| `without-delete-save-guard`   | breaks   | Without the Saves guard, the first Codex finding on [Export linked Android saves to their source with conflict recovery](https://github.com/woahitsraj/PKSX/pull/488) comes back: an app kill leaves a pending record, the Save File is deleted, and a rescan makes a new Save File that the plugin always rejects. |
| `without-delete-queue`        | breaks   | Without the document queue in `guardDelete`, the delete race comes back: the delete commits between the Export's journal write and its write to the emulator file. See Fixed findings.                                                                                                                              |
| `without-delete-backup-guard` | breaks   | Without the Backup Browser guard, the second finding comes back: the pre-export Backup is deleted while recovery needs it.                                                                                                                                                                                          |

`ok` means the result is as expected. `CHANGED` means a change made a rule break or hold. When a rule that held now breaks, the change adds a bug or the model edit is wrong.

## Actions and code

| Action                                         | Code                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RescanSnapshot`, `RescanImport`               | `LinkedSaveDiscovery.#scan` (`runtime.svelte.ts`) reads `listSaves`, then calls `importLinkedSave`. `CapacitorSavesStorage.importSave` returns the existing Save File for the same `linkedDocumentId`.                                                                                                                                                                                                                  |
| `ObserveAny`                                   | `LinkedSaveSources.observe`, called by `checkSources`. `Inspect` is `LinkedSavesPlugin.inspect` with `source()`: it rejects a new owner while the old one is pending, clears a pending record when the file has the `afterHash` (completed) or the `beforeHash` (not written).                                                                                                                                          |
| `LoadExternalAny`                              | `LinkedSaveSources.loadExternal` and `LinkedSavesPlugin.accept`.                                                                                                                                                                                                                                                                                                                                                        |
| `ExportStartAny`                               | `LinkedSaveSources.export` up to `createBackup`: inspect, refuse a pending record, accept equal bytes, refuse a changed or damaged emulator file.                                                                                                                                                                                                                                                                       |
| `RecoverStartAny`                              | `LinkedSaveSources.recover` up to `createBackup`: the journal's recovery Backup must exist with the recorded hash.                                                                                                                                                                                                                                                                                                      |
| `ExportBackup`                                 | `storage.createBackup` with reason `linked-source-before-export` (or `linked-source-before-recovery`).                                                                                                                                                                                                                                                                                                                  |
| `WriteJournal`                                 | `LinkedSavesPlugin.write` up to the first `persist`: hash checks, then the pending record.                                                                                                                                                                                                                                                                                                                              |
| `WriteTruncate`                                | `openFileDescriptor(before.uri, "rwt")`, which empties the emulator file.                                                                                                                                                                                                                                                                                                                                               |
| `WriteBytes`                                   | `output.write(bytes)` and `sync()`.                                                                                                                                                                                                                                                                                                                                                                                     |
| `WriteCommit`                                  | The read-back check and the second `persist`, which clears the pending record.                                                                                                                                                                                                                                                                                                                                          |
| `DeleteSaveRequestAny`, `DeleteSaveCommit`     | `SavesGrid.confirmDelete` (request), then `guardLinkedDelete` and `LinkedSaveSources.guardDelete` in the document's `#run` queue: try `#inspect`, read `LinkedSavesPlugin.pending`, refuse with "Restore the emulator file first." when this Save File owns a pending recovery, else `SaveFileEditCoordinator.deleteSave` and `CapacitorSavesStorage.deleteSave`, which removes the Save File and its Backups (commit). |
| `DeleteBackupRequestAny`, `DeleteBackupCommit` | `BackupBrowser.deleteBackup` (request), then the same `guardDelete` with the Backup id: refuse when it is the pending recovery Backup, else `deleteOwnedBackup` (commit).                                                                                                                                                                                                                                               |
| `EmulatorWriteAny`                             | The emulator writes its file.                                                                                                                                                                                                                                                                                                                                                                                           |
| `SourceVanishes`, `SourceReturns`              | The user unlinks the folder (`LinkedSaveDiscovery.unlink`) or moves the file, then links it again. The plugin can then not read the file.                                                                                                                                                                                                                                                                               |
| `AppKill`                                      | The app stops at any step. An error in a step has the same effect.                                                                                                                                                                                                                                                                                                                                                      |

`unsafeWrite` is a ghost variable. It exists only to state `NoWriteWithoutBackup`.

## Fixed findings

Both were found by this model and are fixed on `main`.

1. Source can vanish: an Export left a pending recovery, then the folder was unlinked (or the file became unreadable). The guards read the pending record through `observe`, which needs the emulator file, so they let the delete continue. A rescan then made a Save File that the plugin always rejected. Now `guardDelete` reads the plugin's own record with `LinkedSavesPlugin.pending`, which does not read the emulator file.
2. Delete races Export: the guard and the delete were separate calls, and only the guard waited for a running Export. Boxes does not block Saves or the Backup Browser during an Export, so a delete could remove the Save File and its pre-export Backup before the Export emptied the emulator file. Now `guardDelete` runs the check and the delete as one task in the document's `#run` queue.

## Assumptions and bounds

- One linked document. At most 2 Save Files in one run, 2 Backups at one time, and 3 Exports or recoveries (`MaxSaves`, `MaxLiveBackups`, `MaxExports`). About 227,000 states.
- File contents are three valid values and one torn value. A hash is the same as the bytes.
- One Export or recovery runs at a time. `LinkedSaveSources.#run` queues them for each document, and the plugin runs on one worker thread.
- A delete waits in the document's queue, so it does not run in the middle of an Export or recovery of that document. If the Save File is already gone when the queued delete runs, nothing happens.
- `LinkedSavesPlugin.pending` reports a pending record only when its `saveFileId` is the Save File to delete. A Save File that the plugin already rejects for an older owner can be deleted.
- Each `persist` to `SharedPreferences` is atomic (`commit()`).
- The rescan can remove a document from the "dismissed" list, because linking the folder again clears it.
- Left out: Workspace edits, `Export a copy`, Cloud Sync, more than one linked document, Backup pruning, and the content of the dismissed list.
- A pass covers this model only, not the whole system.
