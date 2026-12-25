import { gap } from './questions.ts'

/** En rubrik som i tidningen. Luckan fylls i när facit visas. */
export function Headline({ text, fill }: { text: string; fill?: string }) {
  const [before, after] = text.split(gap, 2)
  return (
    <blockquote className="headline">
      {before}
      {after !== undefined && <>{fill ? <mark>{fill}</mark> : <span className="gap" role="img" aria-label="lucka" />}{after}</>}
    </blockquote>
  )
}
