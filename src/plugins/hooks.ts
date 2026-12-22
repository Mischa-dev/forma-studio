import { useSyncExternalStore } from 'react'
import type { Track } from '../model'
import { helper } from './helper'
import { hosted } from './schema'
import { pluginState, watchPlugins, type PluginState } from './session'

// Kept apart from the engine, which also runs in tests and tools without React.
export const useHelper = () => useSyncExternalStore(helper.watch, helper.get)

/** How this track's plugin is doing. Before it has been started, say whether it could be. */
export function usePlugin(track: Track): PluginState {
  const state = useSyncExternalStore(watchPlugins, () => pluginState(track.id))
  const { status, searching, plugins } = useHelper()
  const plugin = hosted(track)
  if (!plugin || state.status !== 'idle') return state
  if (status !== 'ready') return { status: 'away', window: false }
  return searching || plugins.some((p) => p.id === plugin.id) ? state : { status: 'missing', window: false }
}
