import { render } from 'preact'
import { registerSW } from 'virtual:pwa-register'
import './styles.css'
import { load } from './model'
import { App } from './ui/App'

render(<App />, document.getElementById('root')!)
load()
registerSW({ immediate: true })
