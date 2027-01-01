import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { Capacitor } from '@capacitor/core'
import EspacioCuenta from './components/EspacioCuenta.jsx'
import VisorImagen from './components/VisorImagen.jsx'

// Lee el token guardado por EspacioCuenta en sessionStorage
function obtenerTokenSesion() {
  for (let i = 0; i < sessionStorage.length; i += 1) {
    try {
      const clave = sessionStorage.key(i)
      const data = JSON.parse(sessionStorage.getItem(clave) || 'null')
      if (data?.token && data?.username) {
        return data.token
      }
    } catch {
      // Ignora entradas que no sean JSON válido
    }
  }
  return null
}

// Intercepta fetch para enviar el token en todas las peticiones al puerto 8000
const originalFetch = window.fetch.bind(window)
window.fetch = (input, init = {}) => {
  const url = typeof input === 'string' ? input : input?.url || ''
  if (url.includes(':8000')) {
    const token = obtenerTokenSesion()
    if (token) {
      const headers = new Headers(init.headers || {})
      if (!headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`)
      }
      return originalFetch(input, { ...init, headers })
    }
  }
  return originalFetch(input, init)
}

function Root() {
  const esAndroid = Capacitor.getPlatform() === 'android'
  const [mostrarApp, setMostrarApp] = useState(esAndroid)

  if (mostrarApp) {
    return <><App /><VisorImagen /></>
  }

  return (
    <>
      <EspacioCuenta />
      <button
        type="button"
        onClick={() => setMostrarApp(true)}
        style={{
          position: 'fixed',
          bottom: '20px',
          right: '20px',
          zIndex: 9999,
          padding: '12px 20px',
          borderRadius: '10px',
          border: 'none',
          background: '#2563eb',
          color: '#ffffff',
          fontWeight: '600',
          cursor: 'pointer',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.2)',
        }}
      >
        Ir a la aplicación →
      </button>
    </>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)