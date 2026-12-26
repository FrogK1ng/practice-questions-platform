import type { CSSProperties } from 'react'

interface Snowflake {
  left: number
  size: number
  duration: number
  delay: number
  drift: number
  opacity: number
  glyph: string
}

const FLAKES: Snowflake[] = Array.from({ length: 26 }, (_, index) => ({
  left: (index * 37 + 11) % 100,
  size: index % 3 === 0 ? 5 + (index % 4) : 11 + ((index * 7) % 9),
  duration: 20 + ((index * 5) % 19),
  delay: (index * 13) % 21,
  drift: ((index % 5) - 2) * 17,
  opacity: 0.24 + (index % 4) * 0.07,
  glyph: index % 3 === 0 ? '•' : '❄',
}))

/**
 * Purely decorative, fixed-position winter snowfall. The layer never takes
 * pointer or assistive-technology focus; reduced-motion users see no motion.
 */
export function Snowfall({ enabled }: { enabled: boolean }) {
  if (!enabled) return null
  return (
    <div className="snowfall" aria-hidden="true">
      {FLAKES.map((flake, index) => {
        const style = {
          left: `${flake.left}%`,
          fontSize: `${flake.size}px`,
          animationDuration: `${flake.duration}s`,
          animationDelay: `-${flake.delay}s`,
          '--snow-drift': `${flake.drift}px`,
          '--snow-opacity': flake.opacity,
        } as CSSProperties
        return (
          <span
            className={
              flake.glyph === '•'
                ? 'snowfall__flake snowfall__flake--dot'
                : 'snowfall__flake'
            }
            key={index}
            style={style}
          >
            {flake.glyph}
          </span>
        )
      })}
    </div>
  )
}
