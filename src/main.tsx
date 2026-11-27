import './ui/px' // must run before anything renders
import { render } from 'preact'
import { registerSW } from 'virtual:pwa-register'
import './styles.css'
import * as model from './model'
import * as sync from './sync/sync'
import * as nav from './ui/nav'
import { App } from './ui/App'

render(<App />, document.getElementById('root')!)
model.load()
// New versions install in the background and take over when nothing is being edited,
// so an update never throws away a half-typed expense.
let pendingUpdate: ((reload?: boolean) => Promise<void>) | null = null
const applyWhenIdle = () => { if (pendingUpdate && (!nav.isSheetOpen() || document.visibilityState === 'hidden')) { model.flush(); void pendingUpdate(true) } }
const updateSW = registerSW({ immediate: true, onNeedRefresh() { pendingUpdate = updateSW; applyWhenIdle() } })
setInterval(applyWhenIdle, 3000)
document.addEventListener('visibilitychange', applyWhenIdle)
// Handy for testing in development only.
if (import.meta.env.DEV) Object.assign(window, { __split: { model, sync, nav } })
// iOS ignores user-scalable=no; block pinch zoom so it feels like an app (touch-action covers the rest).
document.addEventListener('gesturestart', e => e.preventDefault())
try { localStorage.removeItem('lab-sb'); localStorage.removeItem('lab-cs') } catch {} // leftovers of a removed test panel
