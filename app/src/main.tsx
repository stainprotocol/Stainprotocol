import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'
import { ProtocolProvider } from './lib/protocol'
import { WalletProvider } from './lib/wallet'

// A tab left open across a deploy requests chunks that no longer exist; reload once to pick up the new build.
window.addEventListener('vite:preloadError', (e) => {
  if (sessionStorage.getItem('chunk-reload')) return
  e.preventDefault()
  sessionStorage.setItem('chunk-reload', '1')
  location.reload()
})
window.addEventListener('load', () => setTimeout(() => sessionStorage.removeItem('chunk-reload'), 10_000))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <WalletProvider>
        <ProtocolProvider>
          <App />
        </ProtocolProvider>
      </WalletProvider>
    </BrowserRouter>
  </StrictMode>,
)
