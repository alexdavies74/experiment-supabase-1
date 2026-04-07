import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import type { Studio, Class, Booking } from '../lib/types'
import ClassForm from './ClassForm'

interface Props {
  studio: Studio
  userId: string
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

interface ClassWithBookings extends Class {
  bookings: Booking[]
  newSignupFlash: boolean
}

export default function StudioManager({ studio }: Props) {
  const [classes, setClasses] = useState<ClassWithBookings[]>([])
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState(false)

  const studioLink = `${window.location.origin}/studio/${studio.id}`

  // Load classes + their bookings
  const loadClasses = useCallback(async () => {
    const { data: classRows } = await supabase
      .from('classes')
      .select('*')
      .eq('studio_id', studio.id)
      .order('start_time')

    if (!classRows) { setLoading(false); return }

    const classIds = classRows.map(c => c.id)
    const { data: bookingRows } = classIds.length
      ? await supabase.from('bookings').select('*').in('class_id', classIds)
      : { data: [] }

    setClasses(
      classRows.map(c => ({
        ...c,
        bookings: (bookingRows ?? []).filter(b => b.class_id === c.id),
        newSignupFlash: false,
      }))
    )
    setLoading(false)
  }, [studio.id])

  useEffect(() => {
    loadClasses()
  }, [loadClasses])

  // Realtime: watch classes (booked_count changes) and bookings (new rows)
  useEffect(() => {
    const classChannel = supabase
      .channel(`studio-classes-${studio.id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'classes', filter: `studio_id=eq.${studio.id}` },
        (payload) => {
          setClasses(prev =>
            prev.map(c =>
              c.id === payload.new.id
                ? { ...c, ...(payload.new as Class) }
                : c
            )
          )
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'bookings' },
        (payload) => {
          const booking = payload.new as Booking
          setClasses(prev =>
            prev.map(c => {
              if (c.id !== booking.class_id) return c
              // Only add if not already present (avoid duplicates)
              if (c.bookings.some(b => b.id === booking.id)) return c
              return {
                ...c,
                bookings: [...c.bookings, booking],
                newSignupFlash: true,
              }
            })
          )
          // Clear flash after 3 s
          setTimeout(() => {
            setClasses(prev =>
              prev.map(c =>
                c.id === booking.class_id ? { ...c, newSignupFlash: false } : c
              )
            )
          }, 3000)
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'bookings' },
        (payload) => {
          const booking = payload.old as Booking
          setClasses(prev =>
            prev.map(c =>
              c.id === booking.class_id
                ? { ...c, bookings: c.bookings.filter(b => b.id !== booking.id) }
                : c
            )
          )
        }
      )
      .subscribe()

    return () => { supabase.removeChannel(classChannel) }
  }, [studio.id])

  function handleClassCreated(cls: Class) {
    setClasses(prev => [
      ...prev,
      { ...cls, bookings: [], newSignupFlash: false },
    ].sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime()))
  }

  async function handleDeleteClass(classId: string) {
    // Optimistic removal
    setClasses(prev => prev.filter(c => c.id !== classId))
    await supabase.from('classes').delete().eq('id', classId)
  }

  async function copyLink() {
    await navigator.clipboard.writeText(studioLink)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  async function signOut() {
    await supabase.auth.signOut()
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-gray-900">{studio.name}</h1>
          <p className="text-xs text-gray-400">Studio manager</p>
        </div>
        <button
          onClick={signOut}
          className="text-sm text-gray-500 hover:text-gray-700"
        >
          Sign out
        </button>
      </header>

      <div className="max-w-2xl mx-auto p-4 space-y-6">
        {/* Shareable link */}
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
          <p className="text-sm font-semibold text-indigo-800 mb-2">Customer booking link</p>
          <div className="flex items-center gap-2">
            <span className="flex-1 text-xs text-indigo-700 bg-white border border-indigo-200 rounded-lg px-3 py-1.5 truncate font-mono">
              {studioLink}
            </span>
            <button
              onClick={copyLink}
              className="shrink-0 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
            >
              {copied ? 'Copied!' : 'Copy link'}
            </button>
          </div>
        </div>

        {/* Add class form */}
        <ClassForm studioId={studio.id} onCreated={handleClassCreated} />

        {/* Class list */}
        <div>
          <h2 className="text-sm font-semibold text-gray-700 mb-3">
            Schedule ({classes.length} {classes.length === 1 ? 'class' : 'classes'})
          </h2>

          {loading && (
            <p className="text-sm text-gray-400 text-center py-8">Loading…</p>
          )}

          {!loading && classes.length === 0 && (
            <p className="text-sm text-gray-400 text-center py-8">
              No classes yet. Add one above.
            </p>
          )}

          <div className="space-y-3">
            {classes.map(cls => {
              const spotsLeft = cls.capacity - cls.booked_count
              return (
                <div
                  key={cls.id}
                  className={`bg-white rounded-xl border p-4 transition-colors ${
                    cls.newSignupFlash ? 'border-green-400 bg-green-50' : 'border-gray-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold text-gray-900">{cls.title}</p>
                        {cls.newSignupFlash && (
                          <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">
                            New signup!
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {formatTime(cls.start_time)} → {formatTime(cls.end_time)}
                      </p>
                      <div className="mt-2 flex items-center gap-3">
                        <span className="text-sm font-medium text-gray-700">
                          {cls.booked_count} / {cls.capacity} booked
                        </span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          spotsLeft === 0
                            ? 'bg-red-100 text-red-700'
                            : spotsLeft <= 3
                            ? 'bg-yellow-100 text-yellow-700'
                            : 'bg-green-100 text-green-700'
                        }`}>
                          {spotsLeft === 0 ? 'Full' : `${spotsLeft} spot${spotsLeft !== 1 ? 's' : ''} left`}
                        </span>
                      </div>

                      {/* Booking list (visible only to owner) */}
                      {cls.bookings.length > 0 && (
                        <div className="mt-2 space-y-0.5">
                          {cls.bookings.map(b => (
                            <p key={b.id} className="text-xs text-gray-400">
                              Signup at {new Date(b.created_at).toLocaleTimeString()}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      onClick={() => handleDeleteClass(cls.id)}
                      className="shrink-0 text-xs text-red-400 hover:text-red-600 transition-colors"
                      aria-label="Delete class"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
