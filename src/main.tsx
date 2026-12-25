import '@fontsource-variable/bricolage-grotesque'
import '@fontsource/shrikhand/latin-400.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Host } from './Host.tsx'
import { PlayerPage } from './PlayerPage.tsx'
import { Start } from './Start.tsx'
import { Tv } from './Tv.tsx'
import './style.css'

function App() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const onChange = () => {
      setHash(location.hash)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  const [page, ...rest] = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent)
  const code = (rest[0] ?? '').toUpperCase()
  if (page === 'g' && code) return <PlayerPage key={code} code={code} />
  if (page === 'tv' && code) return <Tv key={code} code={code} />
  if (page === 'spelledare') return <Host path={rest} />
  return <Start />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
