export interface Studio {
  id: string
  name: string
  owner_id: string
  created_at: string
}

export interface Class {
  id: string
  studio_id: string
  title: string
  start_time: string
  end_time: string
  capacity: number
  booked_count: number
  created_at: string
}

export interface Booking {
  id: string
  class_id: string
  user_id: string
  created_at: string
}

// Minimal Supabase Database type for the generic client
export interface Database {
  public: {
    Tables: {
      studios: {
        Row: Studio
        Insert: Omit<Studio, 'id' | 'created_at'>
        Update: Partial<Omit<Studio, 'id' | 'created_at'>>
      }
      classes: {
        Row: Class
        Insert: Omit<Class, 'id' | 'created_at' | 'booked_count'>
        Update: Partial<Omit<Class, 'id' | 'created_at'>>
      }
      bookings: {
        Row: Booking
        Insert: Omit<Booking, 'id' | 'created_at'>
        Update: Partial<Omit<Booking, 'id' | 'created_at'>>
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
  }
}
