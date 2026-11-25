export enum BackgroundJobStatus {
  QUEUED = 'queued',
  RUNNING = 'running',
  /** Import validation finished; rows are ready for review or commit. */
  READY = 'ready',
  /** Import commit is in progress. */
  COMMITTING = 'committing',
  DONE = 'done',
  FAILED = 'failed',
}

export enum BackgroundJobType {
  CATALOG_IMPORT_VALIDATE = 'catalog_import_validate',
  CATALOG_IMPORT_COMMIT = 'catalog_import_commit',
}
