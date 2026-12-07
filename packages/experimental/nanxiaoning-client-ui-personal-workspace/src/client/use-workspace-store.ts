/**
 * React binding for the personal workspace store plus the browser file-import
 * helper shared by the workspace, assets, and knowledge pages.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import { useCallback, useEffect, useState } from 'react'
import type { StorageLike } from './personal-store.ts'
import {
  DEFAULT_WORKSPACE_STATE,
  createLocalEntry,
  keepsText,
  readWorkspaceState,
  writeWorkspaceState,
  type LocalFileEntry,
  type WorkspaceState,
} from './workspace-store.ts'

/** State plus a persist-first updater. */
export interface WorkspaceStoreBinding {
  readonly state: WorkspaceState
  /**
   * Apply an update and persist it. The updater must be pure.
   * @param transition - state transition.
   */
  readonly update: (transition: (state: WorkspaceState) => WorkspaceState) => void
}

/**
 * Load the browser-local workspace state after mount and persist every update.
 * @param storage - lazy storage face; undefined outside a browser.
 * @returns the current state and its updater.
 */
export function useWorkspaceStore(storage: () => StorageLike | undefined): WorkspaceStoreBinding {
  const [state, setState] = useState<WorkspaceState>(DEFAULT_WORKSPACE_STATE)

  useEffect(() => {
    const store = storage()
    setState(store === undefined ? DEFAULT_WORKSPACE_STATE : readWorkspaceState(store))
  }, [storage])

  const update = useCallback((transition: (current: WorkspaceState) => WorkspaceState): void => {
    setState((current) => {
      const next = transition(current)
      const store = storage()
      if (store !== undefined) writeWorkspaceState(store, next)
      return next
    })
  }, [storage])

  return { state, update }
}

/**
 * Read browser-selected files into store entries.
 *
 * Text is kept only for small textual files, mirroring the reference
 * prototype: larger files and Office/PDF documents stay metadata-only.
 *
 * @param files - selected browser files.
 * @param knowledge - whether the entries belong to the knowledge page.
 * @returns imported entries, in selection order.
 */
export async function importLocalFiles(
  files: readonly File[],
  knowledge: boolean,
): Promise<LocalFileEntry[]> {
  const entries: LocalFileEntry[] = []
  for (const file of files) {
    const text = keepsText(file.name, file.size) ? await file.text() : undefined
    entries.push(createLocalEntry(file.name, file.type, file.size, text, knowledge))
  }
  return entries
}
