import { useState } from 'react'

export function Start() {
  const [code, setCode] = useState('')
  return (
    <main className="phone">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          location.hash = `#/g/${code.trim().toUpperCase()}`
        }}
      >
        <h1 className="brand">Quizmaskinen</h1>
        <label className="field">
          Spelkod
          <input className="code-input" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6}
            autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} />
        </label>
        <button className="primary" disabled={code.trim().length !== 6}>Gå med</button>
        <a className="quiet-link" href="#/spelledare">Jag är spelledare</a>
      </form>
    </main>
  )
}
