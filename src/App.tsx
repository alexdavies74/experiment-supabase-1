import { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import type { Studio } from './lib/types'
import Auth from './components/Auth'
import StudioCreate from './components/StudioCreate'
import StudioManager from './components/StudioManager'
import BookingView from './components/BookingView'

// ─── Studio page: handles both owner and customer views ───────────────────────
function StudioPage({ session }: { session: Session }) {
  const { studioId } = useParams<{ studioId: string }>()
  const [studio, setStudio] = useState<Studio | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    if (!studioId) return
    supabase
      .from('studios')
      .select('*')
      .eq('id', studioId)
      .single()
      .then(({ data, error }) => {
        if (error || !data) setNotFound(true)
        else setStudio(data)
        setLoading(false)
      })
  }, [studioId])

  if (loading) return <div className="min-h-screen bg-gray-50 flex items-center justify-center text-sm text-gray-400">Loading…</div>
  if (notFound || !studio) return <div className="min-h-screen bg-gray-50 flex items-center justify-center text-sm text-gray-500">Studio not found.</div>

  const isOwner = studio.owner_id === session.user.id

  if (isOwner) {
    return <StudioManager studio={studio} userId={session.user.id} />
  }
  return <BookingView studio={studio} userId={session.user.id} />
}

// ─── Home: redirect owner to their studio, or show create form ────────────────
function HomePage({ session }: { session: Session }) {
  const [studio, setStudio] = useState<Studio | null | undefined>(undefined)

  useEffect(() => {
    supabase
      .from('studios')
      .select('*')
      .eq('owner_id', session.user.id)
      .limit(1)
      .single()
      .then(({ data }) => setStudio(data ?? null))
  }, [session.user.id])

  if (studio === undefined) {
    return <div className="min-h-screen bg-gray-50 flex items-center justify-center text-sm text-gray-400">Loading…</div>
  }

  if (studio) {
    return <Navigate to={`/studio/${studio.id}`} replace />
  }

  return <StudioCreate userId={session.user.id} />
}

// ─── Root with auth gate ───────────────────────────────────────────────────────
function AppRoutes() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
    })
    return () => subscription.unsubscribe()
  }, [])

  if (session === undefined) {
    return <div className="min-h-screen bg-gray-50 flex items-center justify-center text-sm text-gray-400">Loading…</div>
  }

  if (!session) {
    return <Auth />
  }

  return (
    <Routes>
      <Route path="/" element={<HomePage session={session} />} />
      <Route path="/studio/:studioId" element={<StudioPage session={session} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}
