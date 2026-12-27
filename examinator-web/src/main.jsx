import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { Capacitor } from '@capacitor/core'
import EspacioCuenta from './components/EspacioCuenta.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {Capacitor.getPlatform() === 'android' ? <App /> : <EspacioCuenta />}
  </StrictMode>,
)
