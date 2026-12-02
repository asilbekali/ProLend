import { Link } from 'react-router-dom'
import Page from '../components/Page'
import { useAuth } from '../lib/auth'
import { fmtLiveMinutes } from '../lib/balance-format'
import { useWallet } from '../lib/wallet'
import { relTime, useWorks, workTitle } from '../lib/works'
import './Home.css'

const tools = [
  { number: '01', title: 'Real-time translation', detail: 'Listen and speak across languages, live.', to: '/realtime', glyph: '◉', action: 'Open live translation' },
  { number: '02', title: 'Text to speech', detail: 'Turn your words into a natural voice.', to: '/tts', glyph: '〰', action: 'Create speech' },
  { number: '03', title: 'Speech editor', detail: 'Refine the words and timing of a dub.', to: '/editor', glyph: '✳', action: 'Edit speech' },
  { number: '04', title: 'AI Voiceover', detail: 'Build and edit a narrated video.', to: '/video-editor', glyph: '▤', action: 'Open editor' },
] as const

export default function Home() {
  const { user } = useAuth()
  const wallet = useWallet()
  const { works, ready } = useWorks()
  const firstName = user?.name?.trim().split(/\s+/)[0] || 'there'
  const recent = [...works].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3)
  const liveBalance = wallet.realtimeUnlimited ? 'Unlimited' : fmtLiveMinutes(wallet.realtimeSeconds + wallet.realtimeTrialSecondsLeft)
  const balance = (value: string) => wallet.loading ? '…' : wallet.available ? value : 'Unavailable'

  return <Page className="workspace-home">
    <div className="workspace-heading">
      <div><div className="workspace-kicker"><span className="workspace-live-dot" /> YOUR WORKSPACE</div>
        <h1>Good to see you,<br /><em>{firstName}.</em></h1>
        <p>Your voice tools, projects and credits, all in one place.</p>
      </div>
      <div className="workspace-heading-mark" aria-hidden="true"><span>TH</span><span>LABS / 01</span></div>
    </div>
    <div className="workspace-grid">
      <section className="workspace-feature" aria-labelledby="studio-heading">
        <div className="workspace-feature-copy">
          <span className="workspace-feature-tag">VIDEO DUBBING <span>↗</span></span>
          <div><h2 id="studio-heading">Make your<br /><em>story travel.</em></h2>
            <p>Translate your videos with your voice, in the Studio.</p></div>
          <Link className="workspace-primary" to="/studio">Open Studio <span aria-hidden="true">↗</span></Link>
        </div>
        <div className="workspace-art" aria-hidden="true"><div className="workspace-orbit orbit-one" /><div className="workspace-orbit orbit-two" /><div className="workspace-disc"><span>▶</span></div><div className="workspace-art-caption">A NEW VOICE<br />FOR EVERY STORY</div></div>
      </section>
      <section className="workspace-wallet" aria-labelledby="wallet-heading">
        <div className="workspace-section-heading"><div><span className="workspace-eyebrow">YOUR BALANCES</span><h2 id="wallet-heading">Ready when you are.</h2></div><Link to="/plans">View billing ↗</Link></div>
        <div className="workspace-balance"><div className="workspace-balance-label"><span>◉</span><div><strong>Real-time</strong><small>For live translation</small></div></div><div className="workspace-balance-value">{balance(liveBalance)}</div><Link to="/plans#realtime">Add live credits <span>↗</span></Link></div>
        <div className="workspace-balance"><div className="workspace-balance-label"><span>◈</span><div><strong>Studio</strong><small>For your creative tools</small></div></div><div className="workspace-balance-value">{balance(`${wallet.balance.toLocaleString()} tokens`)}</div><Link to="/plans#tokens">Add Studio credits <span>↗</span></Link></div>
        <p className="workspace-wallet-note">Live and Studio credits are separate balances.</p>
      </section>
    </div>
    <section className="workspace-tools" aria-labelledby="tools-heading">
      <div className="workspace-section-heading"><div><span className="workspace-eyebrow">EXPLORE</span><h2 id="tools-heading">What will you create?</h2></div><span className="workspace-section-index">04 TOOLS / ONE WORKSPACE</span></div>
      <div className="workspace-tool-grid">{tools.map(tool => <Link key={tool.to} to={tool.to} className="workspace-tool">
        <div className="workspace-tool-top"><span>{tool.number} / TOOL</span><span aria-hidden="true">↗</span></div>
        <div className="workspace-tool-glyph" aria-hidden="true">{tool.glyph}</div>
        <h3>{tool.title}</h3><p>{tool.detail}</p><span className="workspace-tool-action">{tool.action} <span aria-hidden="true">→</span></span>
      </Link>)}</div>
    </section>
    <section className="workspace-recent" aria-labelledby="recent-heading">
      <div className="workspace-section-heading"><div><span className="workspace-eyebrow">YOUR LIBRARY</span><h2 id="recent-heading">Recent work.</h2></div><Link to="/works">See all works ↗</Link></div>
      {!ready ? <p className="workspace-empty">Loading your work…</p> : recent.length === 0 ? <div className="workspace-empty"><span>Nothing here yet.</span><p>Your finished and in-progress dubs will appear here.</p><Link to="/studio">Start in Studio ↗</Link></div> :
        <div className="workspace-recent-list">{recent.map(work => <Link to="/works" key={work.id} className="workspace-recent-row"><span className="workspace-recent-icon">▶</span><span className="workspace-recent-title"><strong>{workTitle(work)}</strong><small>{work.sourceLang.toUpperCase()} → {work.targetLang.toUpperCase()}</small></span><span className="workspace-recent-status">{work.status === 'processing' ? 'In progress' : work.status === 'failed' ? 'Failed' : 'Completed'}</span><span className="workspace-recent-date">{relTime(work.createdAt)}</span><span aria-hidden="true">↗</span></Link>)}</div>}
    </section>
  </Page>
}
