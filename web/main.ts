import './style.css'
import './editor.css'
import './recap'
import './compose'
import './song'
import './check'
import './scopes'
import './workspace'
import './bin'
import './settings'
import './extensions'
import './react'
import './cutout'
import './stems'
import './images'
import './fill'
import './live'
import './act'
import './stream'
import './slow'
import { media } from './media'
import init from '../pkg/monocut'

Object.assign(globalThis, { media })
init().catch(error => {
  document.body.textContent = 'Unable to load monoCut. ' + error
})
