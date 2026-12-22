import { localKey } from '../home'
const flag = () => 'forma:backup:' + localKey()
/** Whether a backup folder is connected, without loading any of the backup code. */
export function backupOn() {
  try {
    return localStorage.getItem(flag()) === 'on'
  } catch {
    return false
  }
}
export const markBackup = (on: boolean) =>
  on ? localStorage.setItem(flag(), 'on') : localStorage.removeItem(flag())
