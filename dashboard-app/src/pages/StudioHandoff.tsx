import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Page from '../components/Page'
import { authFetch } from '../lib/http'

const STUDIO = import.meta.env.VITE_STUDIO_URL || 'https://isoqovjorabek2--th-labs-dubbing-web.modal.run'
let pending: Promise<string> | null = null

function studioLink(): Promise<string> {
  pending ??= (async () => {
    const response = await authFetch('/auth/handoff', { method: 'POST' })
    if (!response.ok) throw new Error('Could not open Studio. Please try again.')
    const result = await response.json() as { code?: string }
    if (!result.code) throw new Error('Could not open Studio. Please try again.')
    const url = new URL('/studio', STUDIO)
    url.searchParams.set('code', result.code)
    return url.toString()
  })().finally(() => { pending = null })
  return pending
}

export default function StudioHandoff() {
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let cancelled = false
    void studioLink().then((url) => {
      if (!cancelled) window.location.replace(url)
    }).catch((err: unknown) => {
      if (!cancelled) setError(err instanceof Error ? err.message : 'Could not open Studio.')
    })
    return () => { cancelled = true }
  }, [attempt])
  return <Page className="mx-auto max-w-lg py-16 text-center">
    <h1 className="font-display text-4xl text-primary">{error ? 'Studio is unavailable' : 'Opening Studio…'}</h1>
    <p className="mt-4 text-secondary">{error || 'Preparing your secure session for video dubbing.'}</p>
    {error && <button className="btn-primary focusable mt-6 px-5 py-3" onClick={() => { setError(''); setAttempt((n) => n + 1) }}>Try again</button>}
    <p className="mt-6"><Link className="text-brand underline" to="/">Back to dashboard</Link></p>
  </Page>
}
