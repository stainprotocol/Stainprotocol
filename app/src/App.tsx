import { Vault } from './pages/Vault'
import { useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { useInkHover, useReveal } from './components/Motion'
import { WalletModal } from './components/WalletModal'
import { Borrow } from './pages/Borrow'
import { Docs } from './pages/Docs'
import { Earn } from './pages/Earn'
import { Swap } from './pages/Swap'
import { Faq } from './pages/Faq'
import { Home } from './pages/Home'
import { Market } from './pages/Market'
import { NotFound } from './pages/NotFound'
import { Portfolio } from './pages/Portfolio'
import { Stats } from './pages/Stats'
import { Risk } from './pages/Risk'

export default function App() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  useReveal(pathname)
  useInkHover()
  return (
    <>
      <Header />
      <main key={pathname.split('/')[1]} className="page-in">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/earn" element={<Earn />} />
          <Route path="/borrow" element={<Borrow />} />
          <Route path="/market/:key" element={<Market />} />
          <Route path="/portfolio" element={<Portfolio />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/risk" element={<Risk />} />
          <Route path="/docs" element={<Docs />} />
          <Route path="/docs/:slug" element={<Docs />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/swap" element={<Swap />} />
          <Route path="/vault/:address" element={<Vault />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
      <WalletModal />
    </>
  )
}
