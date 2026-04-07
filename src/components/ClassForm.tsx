import { useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Class } from '../lib/types'

interface Props {
  studioId: string
  onCreated: (cls: Class) => void
}

function toLocalDatetimeValue(date: Date) {
  // Returns a string compatible with <input type="datetime-local">
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    date.getFullYear() +
    '-' + pad(date.getMonth() + 1) +
    '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) +
    ':' + pad(date.getMinutes())
  )
}

function defaultStart() {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  return toLocalDatetimeValue(d)
}

function defaultEnd() {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 2)
  return toLocalDatetimeValue(d)
}

export default function ClassForm({ studioId, onCreated }: Props) {
  const [title, setTitle] = useState('')
  const [startTime, setStartTime] = useState(defaultStart)
  const [endTime, setEndTime] = useState(defaultEnd)
  const [capacity, setCapacity] = useState(10)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    if (new Date(endTime) <= new Date(startTime)) {
      setError('End time must be after start time.')
      return
    }
    setLoading(true)
    setError(null)

    const { data, error } = await supabase
      .from('classes')
      .insert({
        studio_id: studioId,
        title: title.trim(),
        start_time: new Date(startTime).toISOString(),
        end_time: new Date(endTime).toISOString(),
        capacity,
      })
      .select()
      .single()

    setLoading(false)

    if (error) {
      setError(error.message)
    } else {
      onCreated(data)
      setTitle('')
      setStartTime(defaultStart())
      setEndTime(defaultEnd())
      setCapacity(10)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="bg-gray-50 rounded-xl p-4 space-y-3 border border-gray-200">
      <p className="text-sm font-semibold text-gray-700">Add a class</p>

      <div>
        <label className="block text-xs text-gray-500 mb-1">Class name</label>
        <input
          type="text"
          required
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="e.g. Morning Vinyasa"
          className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-gray-500 mb-1">Start time</label>
          <input
            type="datetime-local"
            required
            value={startTime}
            onChange={e => setStartTime(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">End time</label>
          <input
            type="datetime-local"
            required
            value={endTime}
            onChange={e => setEndTime(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs text-gray-500 mb-1">Max participants</label>
        <input
          type="number"
          required
          min={1}
          max={999}
          value={capacity}
          onChange={e => setCapacity(Number(e.target.value))}
          className="w-32 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      {error && (
        <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>
      )}

      <button
        type="submit"
        disabled={loading || !title.trim()}
        className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
      >
        {loading ? 'Adding…' : 'Add class'}
      </button>
    </form>
  )
}
