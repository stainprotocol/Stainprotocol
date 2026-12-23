import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'
import { ProtocolProvider } from './lib/protocol'
import { WalletProvider } from './lib/wallet'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <WalletProvider>
        <ProtocolProvider>
          <App />
        </ProtocolProvider>
      </WalletProvider>
    </BrowserRouter>
  </StrictMode>,
)
