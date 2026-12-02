import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import { lazy, Suspense } from 'react'
import AppShell from './components/layout/AppShell'
import Home from './pages/Home'
import { usePaymentsInvalidation } from './lib/queries'

const StudioHandoff = lazy(() => import('./pages/StudioHandoff'))
const Plans = lazy(() => import('./pages/Plans'))
const PlansSuccess = lazy(() => import('./pages/PlansSuccess'))
const PlansCancel = lazy(() => import('./pages/PlansCancel'))
const Account = lazy(() => import('./pages/Account'))
const MyWorks = lazy(() => import('./pages/MyWorks'))
const Developers = lazy(() => import('./pages/Developers'))
const Docs = lazy(() => import('./pages/Docs'))
const TextToSpeech = lazy(() => import('./pages/TextToSpeech'))
const SpeechEditor = lazy(() => import('./pages/SpeechEditor'))
const VideoEditor = lazy(() => import('./pages/VideoEditor'))
const Realtime = lazy(() => import('./pages/Realtime'))

export default function App() {
  const location = useLocation()
  // Credits also move outside this page (a purchase is claimed on
  // /plans/success after the buyer returns from Lemon Squeezy), so billing queries
  // are invalidated from one place at the root rather than per page.
  usePaymentsInvalidation()
  return (
    // Every route below is signed-in only, and the gate is AppShell itself —
    // a visitor with no session never reaches the router, they are handed back
    // to the landing site. There are deliberately no per-route guards any more:
    // this deployment has no public page to guard the others from, and a guard
    // per route is a guard the next route can forget.
    <AppShell>
      <Suspense fallback={<p role="status" className="p-6 text-sm text-secondary">Loading…</p>}>
      <AnimatePresence mode="wait">
        <Routes location={location} key={location.pathname}>
          <Route path="/" element={<Home />} />
          <Route path="/studio" element={<StudioHandoff />} />
          <Route path="/plans" element={<Plans />} />
          <Route path="/docs" element={<Docs />} />
          <Route path="/developers" element={<Developers />} />
          <Route path="/plans/success" element={<PlansSuccess />} />
          <Route path="/plans/cancel" element={<PlansCancel />} />
          <Route path="/works" element={<MyWorks />} />
          <Route path="/tts" element={<TextToSpeech />} />
          <Route path="/editor" element={<SpeechEditor />} />
          <Route path="/editor/:jobId" element={<SpeechEditor />} />
          <Route path="/video-editor" element={<VideoEditor />} />
          <Route path="/video-editor/:projectId" element={<VideoEditor />} />
          <Route path="/realtime" element={<Realtime />} />
          <Route path="/account" element={<Account />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AnimatePresence>
      </Suspense>
    </AppShell>
  )
}
