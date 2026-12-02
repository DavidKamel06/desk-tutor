export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      course_materials: {
        Row: {
          course_id: string
          created_at: string
          file_path: string | null
          id: string
          kind: string
          page_count: number | null
          page_offset: number
          status: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          file_path?: string | null
          id?: string
          kind?: string
          page_count?: number | null
          page_offset?: number
          status?: string
          title?: string
          user_id?: string
        }
        Update: {
          course_id?: string
          created_at?: string
          file_path?: string | null
          id?: string
          kind?: string
          page_count?: number | null
          page_offset?: number
          status?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_materials_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          canvas_course_id: number | null
          code: string
          created_at: string
          current_chapter: string
          description: string
          exam_date: string | null
          exam_info: string
          id: string
          language: string
          last_synced_at: string | null
          learning_outcomes: string
          literature_list: NonNullable<Json>
          manually_edited_fields: string[]
          my_notes: string
          name: string
          status: string
          syllabus_text: string
          term: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          canvas_course_id?: number | null
          code?: string
          created_at?: string
          current_chapter?: string
          description?: string
          exam_date?: string | null
          exam_info?: string
          id?: string
          language?: string
          last_synced_at?: string | null
          learning_outcomes?: string
          literature_list?: NonNullable<Json>
          manually_edited_fields?: string[]
          my_notes?: string
          name?: string
          status?: string
          syllabus_text?: string
          term?: string
          user_id?: string
        }
        Update: {
          canvas_course_id?: number | null
          code?: string
          created_at?: string
          current_chapter?: string
          description?: string
          exam_date?: string | null
          exam_info?: string
          id?: string
          language?: string
          last_synced_at?: string | null
          learning_outcomes?: string
          literature_list?: NonNullable<Json>
          manually_edited_fields?: string[]
          my_notes?: string
          name?: string
          status?: string
          syllabus_text?: string
          term?: string
          user_id?: string
        }
        Relationships: []
      }
      material_chunks: {
        Row: {
          content: string
          course_id: string
          id: string
          material_id: string
          page_number: number | null
          search: unknown
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          course_id: string
          id?: string
          material_id: string
          page_number?: number | null
          search?: never
          user_id?: string
        }
        Update: {
          content?: string
          course_id?: string
          id?: string
          material_id?: string
          page_number?: number | null
          search?: never
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "material_chunks_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "material_chunks_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "course_materials"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          content: string
          created_at: string
          id: string
          role: string
          session_id: string
          sources: NonNullable<Json>
          status: string
          topic: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          created_at?: string
          id?: string
          role: string
          session_id: string
          sources?: NonNullable<Json>
          status?: string
          topic?: string | null
          user_id?: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          role?: string
          session_id?: string
          sources?: NonNullable<Json>
          status?: string
          topic?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      mistakes: {
        Row: {
          course_id: string | null
          created_at: string
          description: string
          id: string
          resolved: boolean
          topic: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          course_id?: string | null
          created_at?: string
          description?: string
          id?: string
          resolved?: boolean
          topic?: string
          user_id?: string
        }
        Update: {
          course_id?: string | null
          created_at?: string
          description?: string
          id?: string
          resolved?: boolean
          topic?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mistakes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      review_cards: {
        Row: {
          back: string
          course_id: string | null
          created_at: string
          due_at: string
          ease: number
          front: string
          id: string
          interval_days: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          back?: string
          course_id?: string | null
          created_at?: string
          due_at?: string
          ease?: number
          front?: string
          id?: string
          interval_days?: number
          user_id?: string
        }
        Update: {
          back?: string
          course_id?: string | null
          created_at?: string
          due_at?: string
          ease?: number
          front?: string
          id?: string
          interval_days?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_cards_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      sessions: {
        Row: {
          course_id: string | null
          created_at: string
          id: string
          session_date: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          course_id?: string | null
          created_at?: string
          id?: string
          session_date?: string
          title?: string
          user_id?: string
        }
        Update: {
          course_id?: string | null
          created_at?: string
          id?: string
          session_date?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sessions_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      student_profiles: {
        Row: {
          background: string
          preferred_language: string
          program: string
          university: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          background?: string
          preferred_language?: string
          program?: string
          university?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          background?: string
          preferred_language?: string
          program?: string
          university?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_settings: {
        Row: {
          answer_mode: string
          camera_device_id: string | null
          corners: NonNullable<Json>
          default_language: string
          remove_background: boolean
          save_desk_images: boolean
          setup_mode: string
          updated_at: string
          user_id: string
          voice_on: boolean
          whitelines: boolean
        }
        ComputedFields: never
        Insert: {
          answer_mode?: string
          camera_device_id?: string | null
          corners?: NonNullable<Json>
          default_language?: string
          remove_background?: boolean
          save_desk_images?: boolean
          setup_mode?: string
          updated_at?: string
          user_id?: string
          voice_on?: boolean
          whitelines?: boolean
        }
        Update: {
          answer_mode?: string
          camera_device_id?: string | null
          corners?: NonNullable<Json>
          default_language?: string
          remove_background?: boolean
          save_desk_images?: boolean
          setup_mode?: string
          updated_at?: string
          user_id?: string
          voice_on?: boolean
          whitelines?: boolean
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      search_material_chunks: {
        Args: { p_course_id: string; p_limit?: number; p_query: string }
        Returns: {
          content: string
          material_id: string
          page_number: number
          rank: number
          title: string
        }[]
      }
      seed_my_account: { Args: Record<PropertyKey, never>; Returns: undefined }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
