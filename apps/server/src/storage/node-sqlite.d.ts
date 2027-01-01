// Minimal typings for the built-in `node:sqlite` module (Node >= 22.13).
// `@types/node` in this workspace predates it; drop this file once @types/node >= 22 is installed.
declare module 'node:sqlite' {
  type SqlValue = null | number | bigint | string | Uint8Array

  interface StatementResultingChanges {
    changes: number | bigint
    lastInsertRowid: number | bigint
  }

  class StatementSync {
    run(...params: SqlValue[]): StatementResultingChanges
    get(...params: SqlValue[]): Record<string, SqlValue> | undefined
    all(...params: SqlValue[]): Record<string, SqlValue>[]
  }

  class DatabaseSync {
    constructor(path: string)
    exec(sql: string): void
    prepare(sql: string): StatementSync
    close(): void
  }
}
