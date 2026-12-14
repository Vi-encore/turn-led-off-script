import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Popup } from './Popup'
import { followAppearance } from './lib/accent'
import './styles.css'

// The main window and the tray panel load the same page; the main process
// adds ?view=popup for the panel.
const view = new URLSearchParams(location.search).get('view') === 'popup' ? 'popup' : 'main'
document.documentElement.dataset.view = view
followAppearance(location.search)

createRoot(document.getElementById('root')!).render(<StrictMode>{view === 'popup' ? <Popup /> : <App />}</StrictMode>)
