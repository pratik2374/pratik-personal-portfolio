"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import { Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"

const subscribeNoop = () => () => {}

type ViewTransitionDocument = Document & {
  startViewTransition: (cb: () => void | Promise<void>) => {
    ready: Promise<void>
    finished: Promise<void>
  }
}

/**
 * Freezes every CSS transition while the theme flips. Without this, hundreds of
 * `transition-colors` elements fade their colours *after* the switch, so the new
 * theme arrives late, muddy and with dropped frames. Returns the "unfreeze" function.
 */
function freezeTransitions(): () => void {
  const style = document.createElement("style")
  style.textContent = "*,*::before,*::after{transition:none!important}"
  document.head.appendChild(style)
  return () => {
    // Force a style flush with transitions still off, then re-enable on the next frame.
    void window.getComputedStyle(document.body).backgroundColor
    requestAnimationFrame(() => style.remove())
  }
}

/** Apply the theme to <html> right now (next-themes only does it in a later effect). */
function applyThemeNow(theme: "light" | "dark") {
  const root = document.documentElement
  root.classList.remove("light", "dark")
  root.classList.add(theme)
  root.style.colorScheme = theme
}

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  // false during SSR and hydration, true afterwards: the theme is only known on the client.
  const mounted = React.useSyncExternalStore(subscribeNoop, () => true, () => false)

  const toggleTheme = (e: React.MouseEvent<HTMLButtonElement>) => {
    const nextTheme = resolvedTheme === "dark" ? "light" : "dark"
    const doc = document as ViewTransitionDocument
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches

    // No View Transitions (older Firefox/Safari) or reduced motion: switch instantly, no colour fade.
    if (typeof doc.startViewTransition !== "function" || reduceMotion) {
      const unfreeze = freezeTransitions()
      applyThemeNow(nextTheme)
      setTheme(nextTheme)
      unfreeze()
      return
    }

    const rect = e.currentTarget.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))

    const root = document.documentElement
    // Scopes the circular-reveal CSS to this transition so page navigations keep their crossfade.
    root.classList.add("theme-transition")
    let unfreeze = () => {}

    const transition = doc.startViewTransition(() => {
      // Runs after the old page is snapshotted. Everything must reach its final state before
      // the "new" snapshot: transitions frozen, class on <html>, toggle icon (flushSync commits
      // React synchronously). Freezing here rather than before costs one style pass, not two.
      unfreeze = freezeTransitions()
      applyThemeNow(nextTheme)
      flushSync(() => setTheme(nextTheme))
    })

    transition.ready
      .then(() => {
        root.animate(
          {
            clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`],
          },
          {
            duration: 500,
            easing: "cubic-bezier(0.4, 0, 0.2, 1)",
            pseudoElement: "::view-transition-new(root)",
          }
        )
      })
      .catch(() => {
        // Transition skipped (e.g. tab hidden): the theme is already applied, nothing to animate.
      })

    transition.finished.finally(() => {
      root.classList.remove("theme-transition")
      unfreeze()
    })
  }

  if (!mounted) {
    return <div className="w-11 h-11 rounded-lg bg-transparent" />
  }

  const isDark = resolvedTheme === "dark"

  return (
    <button
      onClick={toggleTheme}
      className="relative min-w-[44px] min-h-[44px] rounded-lg text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100/60 dark:hover:bg-gray-800/40 transition-colors flex items-center justify-center cursor-pointer active:scale-[0.92] duration-100 focus-visible:outline-2 focus-visible:outline-orange-500"
      aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
      title={`Switch to ${isDark ? "light" : "dark"} mode`}
    >
      <div className="relative w-4 h-4 flex items-center justify-center pointer-events-none">
        <Sun
          className={`w-4 h-4 transition-[transform,opacity] duration-300 absolute ${
            isDark ? "rotate-90 scale-0 opacity-0 text-orange-400" : "rotate-0 scale-100 opacity-100 text-orange-500"
          }`}
        />
        <Moon
          className={`w-4 h-4 transition-[transform,opacity] duration-300 absolute ${
            isDark ? "rotate-0 scale-100 opacity-100 text-blue-400" : "-rotate-90 scale-0 opacity-0 text-gray-600"
          }`}
        />
      </div>
    </button>
  )
}
