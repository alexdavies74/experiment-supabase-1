import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import type { Studio, Class } from '../lib/types'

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

interface ClassWithMyBooking extends Class {
  myBookingId: string | null
}

export default function BookingView({ studio, userId }: Props) {
  const [classes, setClasses] = useState<ClassWithMyBooking[]>([])
  const [loading, setLoading] = useState(true)
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set())

  const loadData = useCallback(async () => {
    const { data: classRows } = await supabase
      .from('classes')
      .select('*')
      .eq('studio_id', studio.id)
      .order('start_time')

    if (!classRows) { setLoading(false); return }

    const classIds = classRows.map(c => c.id)
    const { data: myBookings } = classIds.length
      ? await supabase
          .from('bookings')
          .select('id, class_id')
          .eq('user_id', userId)
          .in('class_id', classIds)
      : { data: [] }

    const bookingMap = new Map<string, string>()
    ;(myBookings ?? []).forEach(b => bookingMap.set(b.class_id, b.id))

    setClasses(
      classRows.map(c => ({
        ...c,
        myBookingId: bookingMap.get(c.id) ?? null,
      }))
    )
    setLoading(false)
  }, [studio.id, userId])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Realtime: subscribe to classes table for live booked_count updates
  useEffect(() => {
    const channel = supabase
      .channel(`booking-view-${studio.id}`)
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
        { event: 'INSERT', schema: 'public', table: 'classes', filter: `studio_id=eq.${studio.id}` },
        (payload) => {
          const newClass = payload.new as Class
          setClasses(prev =>
            [...prev, { ...newClass, myBookingId: null }].sort(
              (a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
            )
          )
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'classes', filter: `studio_id=eq.${studio.id}` },
        (payload) => {
          setClasses(prev => prev.filter(c => c.id !== payload.old.id))
        }
      )
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [studio.id])

  async function handleBook(cls: ClassWithMyBooking) {
    if (pendingIds.has(cls.id)) return

    // Optimistic update
    const optimisticBookingId = `optimistic-${cls.id}`
    setClasses(prev =>
      prev.map(c =>
        c.id === cls.id
          ? { ...c, booked_count: c.booked_count + 1, myBookingId: optimisticBookingId }
          : c
      )
    )
    setPendingIds(prev => new Set(prev).add(cls.id))

    const { data, error } = await supabase
      .from('bookings')
      .insert({ class_id: cls.id, user_id: userId })
      .select()
      .single()

    setPendingIds(prev => { const s = new Set(prev); s.delete(cls.id); return s })

    if (error) {
      // Rollback
      setClasses(prev =>
        prev.map(c =>
          c.id === cls.id
            ? { ...c, booked_count: c.booked_count - 1, myBookingId: null }
            : c
        )
      )
    } else {
      // Replace optimistic id with real id
      setClasses(prev =>
        prev.map(c =>
          c.id === cls.id ? { ...c, myBookingId: data.id } : c
        )
      )
    }
  }

  async function handleCancel(cls: ClassWithMyBooking) {
    if (!cls.myBookingId || pendingIds.has(cls.id)) return

    const bookingId = cls.myBookingId

    // Optimistic update
    setClasses(prev =>
      prev.map(c =>
        c.id === cls.id
          ? { ...c, booked_count: c.booked_count - 1, myBookingId: null }
          : c
      )
    )
    setPendingIds(prev => new Set(prev).add(cls.id))

    const { error } = await supabase
      .from('bookings')
      .delete()
      .eq('id', bookingId)

    setPendingIds(prev => { const s = new Set(prev); s.delete(cls.id); return s })

    if (error) {
      // Rollback
      setClasses(prev =>
        prev.map(c =>
          c.id === cls.id
            ? { ...c, booked_count: c.booked_count + 1, myBookingId: bookingId }
            : c
        )
      )
    }
  }

  async function signOut() {
    await supabase.auth.signOut()
  }

  const spotsLeft = (cls: Class) => cls.capacity - cls.booked_count

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-gray-900">{studio.name}</h1>
          <p className="text-xs text-gray-400">Class schedule</p>
        </div>
        <button onClick={signOut} className="text-sm text-gray-500 hover:text-gray-700">
          Sign out
        </button>
      </header>

      <div className="max-w-2xl mx-auto p-4 space-y-3">
        {loading && (
          <p className="text-sm text-gray-400 text-center py-12">Loading…</p>
        )}

        {!loading && classes.length === 0 && (
          <p className="text-sm text-gray-400 text-center py-12">
            No classes scheduled yet. Check back soon.
          </p>
        )}

        {classes.map(cls => {
          const left = spotsLeft(cls)
          const booked = cls.myBookingId !== null
          const full = left <= 0 && !booked
          const pending = pendingIds.has(cls.id)

          return (
            <div
              key={cls.id}
              className={`bg-white rounded-xl border p-4 flex items-center gap-4 ${
                booked ? 'border-indigo-300' : 'border-gray-200'
              }`}
            >
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-gray-900">{cls.title}</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {formatTime(cls.start_time)} → {formatTime(cls.end_time)}
                </p>
                <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                  <span className="text-sm text-gray-600">
                    {cls.booked_count} / {cls.capacity} booked
                  </span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                    full
                      ? 'bg-red-100 text-red-700'
                      : left <= 3
                      ? 'bg-yellow-100 text-yellow-700'
                      : 'bg-green-100 text-green-700'
                  }`}>
                    {full ? 'Full' : `${left} spot${left !== 1 ? 's' : ''} left`}
                  </span>
                  {booked && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 font-medium">
                      You're booked
                    </span>
                  )}
                </div>
              </div>

              <div className="shrink-0">
                {booked ? (
                  <button
                    onClick={() => handleCancel(cls)}
                    disabled={pending}
                    className="text-sm border border-gray-300 hover:border-red-300 hover:text-red-600 disabled:opacity-50 text-gray-600 font-medium px-4 py-1.5 rounded-lg transition-colors"
                  >
                    {pending ? '…' : 'Cancel'}
                  </button>
                ) : (
                  <button
                    onClick={() => handleBook(cls)}
                    disabled={full || pending}
                    className="text-sm bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium px-4 py-1.5 rounded-lg transition-colors"
                  >
                    {pending ? '…' : full ? 'Full' : 'Book'}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
