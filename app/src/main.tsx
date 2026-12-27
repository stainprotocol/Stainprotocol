import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'
import { ProtocolProvider } from './lib/protocol'
import { WalletProvider } from './lib/wallet'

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
