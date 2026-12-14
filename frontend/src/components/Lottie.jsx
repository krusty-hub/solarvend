import React, { useEffect, useRef } from 'react'
import { useReducedMotion } from 'motion/react'

// Lazy Lottie player. lottie-web is dynamically imported so it stays out
// of the main bundle. With reduced motion the animation rests on a
// representative frame instead of playing.
export function Lottie({ data, loop = true, className = '', label }) {
  const hostRef = useRef(null)
  const reduce = useReducedMotion()
  useEffect(() => {
    let anim = null
    let cancelled = false
    import('lottie-web').then(mod => {
      if (cancelled || !hostRef.current) return
      const lottie = mod.default || mod
      anim = lottie.loadAnimation({
        container: hostRef.current,
        renderer: 'svg',
        loop,
        autoplay: !reduce,
        animationData: data,
      })
      if (reduce) anim.goToAndStop(Math.floor((data.op || 60) * 0.55), true)
    }).catch(() => {})
    return () => {
      cancelled = true
      if (anim) anim.destroy()
    }
  }, [data, loop, reduce])
  return <div ref={hostRef} className={className} role="img" aria-label={label || 'Animation'} />
}
