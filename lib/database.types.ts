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
      agent_memories: {
        Row: {
          brand_id: string | null
          created_at: string
          created_by: string | null
          data: Json
          id: string
          published_at: string | null
          scope: string
          status: string
          version: number
        }
        Insert: {
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          data: Json
          id?: string
          published_at?: string | null
          scope?: string
          status?: string
          version?: number
        }
        Update: {
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          data?: Json
          id?: string
          published_at?: string | null
          scope?: string
          status?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agent_memories_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_runs: {
        Row: {
          brand_id: string | null
          conversation_id: string | null
          created_at: string
          error: string | null
          id: string
          input: Json | null
          latency_ms: number | null
          memory_version: number | null
          output: string | null
          tokens_in: number | null
          tokens_out: number | null
          tool_calls: Json | null
        }
        Insert: {
          brand_id?: string | null
          conversation_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          input?: Json | null
          latency_ms?: number | null
          memory_version?: number | null
          output?: string | null
          tokens_in?: number | null
          tokens_out?: number | null
          tool_calls?: Json | null
        }
        Update: {
          brand_id?: string | null
          conversation_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          input?: Json | null
          latency_ms?: number | null
          memory_version?: number | null
          output?: string | null
          tokens_in?: number | null
          tokens_out?: number | null
          tool_calls?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_runs_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_runs_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      appointments: {
        Row: {
          brand_id: string | null
          campaign_id: string | null
          contact_id: string
          conversation_id: string | null
          created_at: string
          end_at: string
          google_event_id: string | null
          id: string
          meet_link: string | null
          modality: string
          notes: string | null
          service: string
          start_at: string
          status: string
          updated_at: string
        }
        Insert: {
          brand_id?: string | null
          campaign_id?: string | null
          contact_id: string
          conversation_id?: string | null
          created_at?: string
          end_at: string
          google_event_id?: string | null
          id?: string
          meet_link?: string | null
          modality: string
          notes?: string | null
          service: string
          start_at: string
          status?: string
          updated_at?: string
        }
        Update: {
          brand_id?: string | null
          campaign_id?: string | null
          contact_id?: string
          conversation_id?: string | null
          created_at?: string
          end_at?: string
          google_event_id?: string | null
          id?: string
          meet_link?: string | null
          modality?: string
          notes?: string | null
          service?: string
          start_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointments_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      brands: {
        Row: {
          created_at: string
          id: string
          key: string
          name: string
        }
        Insert: {
          created_at?: string
          id?: string
          key: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          key?: string
          name?: string
        }
        Relationships: []
      }
      campaign_recipients: {
        Row: {
          button_clicked: string | null
          campaign_id: string
          contact_id: string
          delivered_at: string | null
          error_code: string | null
          error_title: string | null
          exclusion_reason: string | null
          id: string
          interest_summary: string | null
          lead_status: string
          read_at: string | null
          replied_at: string | null
          retry_count: number
          sent_at: string | null
          status: string
          step: string
          updated_at: string
          wamid: string | null
        }
        Insert: {
          button_clicked?: string | null
          campaign_id: string
          contact_id: string
          delivered_at?: string | null
          error_code?: string | null
          error_title?: string | null
          exclusion_reason?: string | null
          id?: string
          interest_summary?: string | null
          lead_status?: string
          read_at?: string | null
          replied_at?: string | null
          retry_count?: number
          sent_at?: string | null
          status?: string
          step?: string
          updated_at?: string
          wamid?: string | null
        }
        Update: {
          button_clicked?: string | null
          campaign_id?: string
          contact_id?: string
          delivered_at?: string | null
          error_code?: string | null
          error_title?: string | null
          exclusion_reason?: string | null
          id?: string
          interest_summary?: string | null
          lead_status?: string
          read_at?: string | null
          replied_at?: string | null
          retry_count?: number
          sent_at?: string | null
          status?: string
          step?: string
          updated_at?: string
          wamid?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_recipients_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          agent_mode: string | null
          audience: Json
          brand_id: string
          button_actions: Json
          completed_at: string | null
          created_at: string
          created_by: string | null
          followup: Json
          id: string
          name: string
          objective: string
          pause_reason: string | null
          schedule: Json
          started_at: string | null
          stats: Json
          status: string
          template_id: string | null
          timeline: Json
          updated_at: string
          variable_mapping: Json
        }
        Insert: {
          agent_mode?: string | null
          audience?: Json
          brand_id: string
          button_actions?: Json
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          followup?: Json
          id?: string
          name: string
          objective: string
          pause_reason?: string | null
          schedule?: Json
          started_at?: string | null
          stats?: Json
          status?: string
          template_id?: string | null
          timeline?: Json
          updated_at?: string
          variable_mapping?: Json
        }
        Update: {
          agent_mode?: string | null
          audience?: Json
          brand_id?: string
          button_actions?: Json
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          followup?: Json
          id?: string
          name?: string
          objective?: string
          pause_reason?: string | null
          schedule?: Json
          started_at?: string | null
          stats?: Json
          status?: string
          template_id?: string | null
          timeline?: Json
          updated_at?: string
          variable_mapping?: Json
        }
        Relationships: [
          {
            foreignKeyName: "campaigns_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaigns_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "templates"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_brands: {
        Row: {
          brand_id: string
          contact_id: string
          created_at: string
          import_id: string | null
        }
        Insert: {
          brand_id: string
          contact_id: string
          created_at?: string
          import_id?: string | null
        }
        Update: {
          brand_id?: string
          contact_id?: string
          created_at?: string
          import_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contact_brands_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_brands_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_brands_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "imports"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_fields: {
        Row: {
          created_at: string
          id: string
          key: string
          label: string
          options: Json
          type: string
        }
        Insert: {
          created_at?: string
          id?: string
          key: string
          label: string
          options?: Json
          type: string
        }
        Update: {
          created_at?: string
          id?: string
          key?: string
          label?: string
          options?: Json
          type?: string
        }
        Relationships: []
      }
      contacts: {
        Row: {
          bsuid: string | null
          city: string | null
          company: string | null
          consent_origin: string | null
          consent_status: string
          created_at: string
          custom_fields: Json
          email: string | null
          first_name: string | null
          id: string
          last_marketing_at: string | null
          last_name: string | null
          lead_status: string
          notes: string | null
          opt_out_reason: string | null
          opted_out_at: string | null
          phone: string | null
          phone_type: string
          phone_valid: boolean
          role: string | null
          updated_at: string
          username: string | null
          wa_id: string | null
        }
        Insert: {
          bsuid?: string | null
          city?: string | null
          company?: string | null
          consent_origin?: string | null
          consent_status?: string
          created_at?: string
          custom_fields?: Json
          email?: string | null
          first_name?: string | null
          id?: string
          last_marketing_at?: string | null
          last_name?: string | null
          lead_status?: string
          notes?: string | null
          opt_out_reason?: string | null
          opted_out_at?: string | null
          phone?: string | null
          phone_type?: string
          phone_valid?: boolean
          role?: string | null
          updated_at?: string
          username?: string | null
          wa_id?: string | null
        }
        Update: {
          bsuid?: string | null
          city?: string | null
          company?: string | null
          consent_origin?: string | null
          consent_status?: string
          created_at?: string
          custom_fields?: Json
          email?: string | null
          first_name?: string | null
          id?: string
          last_marketing_at?: string | null
          last_name?: string | null
          lead_status?: string
          notes?: string | null
          opt_out_reason?: string | null
          opted_out_at?: string | null
          phone?: string | null
          phone_type?: string
          phone_valid?: boolean
          role?: string | null
          updated_at?: string
          username?: string | null
          wa_id?: string | null
        }
        Relationships: []
      }
      conversations: {
        Row: {
          active_brand_id: string | null
          active_campaign_id: string | null
          bot_enabled: boolean
          bot_mode_override: string | null
          bot_paused_until: string | null
          contact_id: string
          created_at: string
          id: string
          last_inbound_at: string | null
          last_message_at: string
          last_processed_inbound_at: string | null
          needs_human: boolean
          processing_lock_until: string | null
          status: string
          summary: string | null
          unread_count: number
        }
        Insert: {
          active_brand_id?: string | null
          active_campaign_id?: string | null
          bot_enabled?: boolean
          bot_mode_override?: string | null
          bot_paused_until?: string | null
          contact_id: string
          created_at?: string
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string
          last_processed_inbound_at?: string | null
          needs_human?: boolean
          processing_lock_until?: string | null
          status?: string
          summary?: string | null
          unread_count?: number
        }
        Update: {
          active_brand_id?: string | null
          active_campaign_id?: string | null
          bot_enabled?: boolean
          bot_mode_override?: string | null
          bot_paused_until?: string | null
          contact_id?: string
          created_at?: string
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string
          last_processed_inbound_at?: string | null
          needs_human?: boolean
          processing_lock_until?: string | null
          status?: string
          summary?: string | null
          unread_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "conversations_active_brand_id_fkey"
            columns: ["active_brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_active_campaign_id_fkey"
            columns: ["active_campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: true
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      imports: {
        Row: {
          brand_id: string
          consent_confirmed_by: string
          consent_obtained_by: string
          consent_period: string
          consent_source: string
          created: number
          created_at: string
          duplicates: number
          file_name: string
          id: string
          invalid: number
          landlines: number
          total_rows: number
          updated: number
        }
        Insert: {
          brand_id: string
          consent_confirmed_by: string
          consent_obtained_by: string
          consent_period: string
          consent_source: string
          created?: number
          created_at?: string
          duplicates?: number
          file_name: string
          id?: string
          invalid?: number
          landlines?: number
          total_rows?: number
          updated?: number
        }
        Update: {
          brand_id?: string
          consent_confirmed_by?: string
          consent_obtained_by?: string
          consent_period?: string
          consent_source?: string
          created?: number
          created_at?: string
          duplicates?: number
          file_name?: string
          id?: string
          invalid?: number
          landlines?: number
          total_rows?: number
          updated?: number
        }
        Relationships: [
          {
            foreignKeyName: "imports_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_items: {
        Row: {
          active: boolean
          brand_id: string
          content: string
          id: string
          kind: string
          metadata: Json
          position: number
          search: unknown
          title: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          brand_id: string
          content?: string
          id?: string
          kind: string
          metadata?: Json
          position?: number
          search?: unknown
          title: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          brand_id?: string
          content?: string
          id?: string
          kind?: string
          metadata?: Json
          position?: number
          search?: unknown
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_items_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string | null
          campaign_id: string | null
          conversation_id: string
          created_at: string
          direction: string
          error: string | null
          error_code: string | null
          id: string
          interactive: Json | null
          media_id: string | null
          raw: Json | null
          received_at: string
          sender: string
          status: string
          storage_path: string | null
          suggested: boolean
          template_name: string | null
          transcript: string | null
          type: string
          wamid: string | null
        }
        Insert: {
          body?: string | null
          campaign_id?: string | null
          conversation_id: string
          created_at?: string
          direction: string
          error?: string | null
          error_code?: string | null
          id?: string
          interactive?: Json | null
          media_id?: string | null
          raw?: Json | null
          received_at?: string
          sender: string
          status?: string
          storage_path?: string | null
          suggested?: boolean
          template_name?: string | null
          transcript?: string | null
          type: string
          wamid?: string | null
        }
        Update: {
          body?: string | null
          campaign_id?: string | null
          conversation_id?: string
          created_at?: string
          direction?: string
          error?: string | null
          error_code?: string | null
          id?: string
          interactive?: Json | null
          media_id?: string | null
          raw?: Json | null
          received_at?: string
          sender?: string
          status?: string
          storage_path?: string | null
          suggested?: boolean
          template_name?: string | null
          transcript?: string | null
          type?: string
          wamid?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      quality_events: {
        Row: {
          created_at: string
          id: string
          payload: Json
          type: string
        }
        Insert: {
          created_at?: string
          id?: string
          payload: Json
          type: string
        }
        Update: {
          created_at?: string
          id?: string
          payload?: Json
          type?: string
        }
        Relationships: []
      }
      settings: {
        Row: {
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          value: Json
        }
        Update: {
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      templates: {
        Row: {
          body: string
          brand_id: string
          buttons: Json
          category: string
          created_at: string
          footer: string | null
          header: Json
          id: string
          language: string
          meta_template_id: string | null
          name: string
          quality: string
          rejected_reason: string | null
          status: string
          submitted_at: string | null
          synced_at: string | null
          type: string
          updated_at: string
          variables: Json
        }
        Insert: {
          body: string
          brand_id: string
          buttons?: Json
          category: string
          created_at?: string
          footer?: string | null
          header?: Json
          id?: string
          language?: string
          meta_template_id?: string | null
          name: string
          quality?: string
          rejected_reason?: string | null
          status?: string
          submitted_at?: string | null
          synced_at?: string | null
          type?: string
          updated_at?: string
          variables?: Json
        }
        Update: {
          body?: string
          brand_id?: string
          buttons?: Json
          category?: string
          created_at?: string
          footer?: string | null
          header?: Json
          id?: string
          language?: string
          meta_template_id?: string | null
          name?: string
          quality?: string
          rejected_reason?: string | null
          status?: string
          submitted_at?: string | null
          synced_at?: string | null
          type?: string
          updated_at?: string
          variables?: Json
        }
        Relationships: [
          {
            foreignKeyName: "templates_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      acquire_conversation_lock: {
        Args: { p_conversation_id: string; p_lock_duration_seconds: number }
        Returns: boolean
      }
      campaign_stats: { Args: { p_campaign_id: string }; Returns: Json }
      claim_campaign_batch: {
        Args: {
          p_campaign_daily_cap?: number
          p_campaign_id?: string
          p_day_start?: string
          p_global_daily_cap?: number
          p_limit: number
        }
        Returns: {
          brand_id: string
          campaign_id: string
          contact_id: string
          recipient_id: string
          step: string
          template_id: string
        }[]
      }
      disable_campaigns_cron: { Args: never; Returns: undefined }
      enable_campaigns_cron: {
        Args: { p_app_base_url: string; p_cron_secret: string }
        Returns: number
      }
      ingest_inbound_message: {
        Args: {
          p_body: string
          p_bsuid: string
          p_interactive: Json
          p_media_id: string
          p_name: string
          p_phone: string
          p_raw: Json
          p_sent_at: string
          p_type: string
          p_username: string
          p_wamid: string
        }
        Returns: {
          contact_id: string
          conversation_id: string
          is_new_message: boolean
        }[]
      }
      merge_contacts: {
        Args: { p_primary_contact_id: string; p_secondary_contact_id: string }
        Returns: string
      }
      release_conversation_lock: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      search_knowledge: {
        Args: { p_brand_id: string; p_limit?: number; p_query: string }
        Returns: {
          content: string
          id: string
          kind: string
          metadata: Json
          rank: number
          title: string
        }[]
      }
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
