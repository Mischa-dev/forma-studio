// Imported before anything else, so nothing can ask for the network first.
import { demo } from './flag'
import { guardNetwork } from './guard'

if (demo) {
  guardNetwork()
  // A link to a shared song needs the server it lives on.
  if (new URLSearchParams(location.hash.slice(1)).has('room')) history.replaceState(null, '', '/')
}
