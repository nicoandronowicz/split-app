import { render } from 'preact'
import { registerSW } from 'virtual:pwa-register'
import './styles.css'
import * as model from './model'
import * as sync from './sync/sync'
import * as nav from './ui/nav'
import { App } from './ui/App'

render(<App />, document.getElementById('root')!)
model.load()
registerSW({ immediate: true })
// Handy for testing in development only.
if (import.meta.env.DEV) Object.assign(window, { __split: { model, sync, nav } })
