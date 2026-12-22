import type { PluginState } from './session'

/** What a plugin track's state means for the person looking at it. */
export function pluginStatus(status: PluginState['status']) {
  return {
    idle: 'Starts when you play or open its window.',
    opening: 'Opening…',
    ready: 'Ready to play.',
    away: 'Silent until Forma Plugins is open and connected. Its notes and settings are safe.',
    missing:
      'This plugin isn’t on this computer, so the track is silent here. Its notes and settings are safe.',
    stopped: 'The plugin stopped unexpectedly. Open its window to start it again.',
    failed: 'The plugin wouldn’t open. Open its window to try again.',
  }[status]
}
