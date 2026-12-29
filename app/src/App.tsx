import { lazy, Suspense, useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { Starfield, useInkHover, useReveal } from './components/Motion'
import { WalletModal } from './components/WalletModal'
import { Faq } from './pages/Faq'
import { Home } from './pages/Home'

const Vault = lazy(() => import('./pages/Vault').then((m) => ({ default: m.Vault })))
const Borrow = lazy(() => import('./pages/Borrow').then((m) => ({ default: m.Borrow })))
const Docs = lazy(() => import('./pages/Docs').then((m) => ({ default: m.Docs })))
const Earn = lazy(() => import('./pages/Earn').then((m) => ({ default: m.Earn })))
const Swap = lazy(() => import('./pages/Swap').then((m) => ({ default: m.Swap })))
const Market = lazy(() => import('./pages/Market').then((m) => ({ default: m.Market })))
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })))
const Portfolio = lazy(() => import('./pages/Portfolio').then((m) => ({ default: m.Portfolio })))
const Stats = lazy(() => import('./pages/Stats').then((m) => ({ default: m.Stats })))
const Stake = lazy(() => import('./pages/Stake').then((m) => ({ default: m.Stake })))
const Risk = lazy(() => import('./pages/Risk').then((m) => ({ default: m.Risk })))

export default function App() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  useReveal(pathname)
  useInkHover()
  return (
    <>
      <Starfield />
      <Header />
      <main key={pathname.split('/')[1]} className="page-in">
        <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/earn" element={<Earn />} />
          <Route path="/borrow" element={<Borrow />} />
          <Route path="/market/:key" element={<Market />} />
          <Route path="/portfolio" element={<Portfolio />} />
          <Route path="/stake" element={<Stake />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/risk" element={<Risk />} />
          <Route path="/docs" element={<Docs />} />
          <Route path="/docs/:slug" element={<Docs />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/swap" element={<Swap />} />
          <Route path="/vault/:address" element={<Vault />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </main>
      <Footer />
      <WalletModal />
    </>
  )
}
