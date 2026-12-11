export type UserStatus = "online" | "idle" | "dnd" | "offline";

export type ChannelType = "text" | "voice";

export type MediaType = "image" | "gif" | "file";

export type Profile = {
  id: string;
  username: string;
  avatar_url: string | null;
  banner_url: string | null;
  is_admin: boolean;
  status: UserStatus;
  created_at: string;
  updated_at: string;
};

export type Channel = {
  id: string;
  name: string;
  type: ChannelType;
  position: number;
  created_by: string | null;
  created_at: string;
};

export type Message = {
  id: string;
  channel_id: string;
  user_id: string;
  content: string | null;
  media_url: string | null;
  media_type: MediaType | null;
  client_nonce: string | null;
  created_at: string;
  updated_at: string | null;
};

type EmptyRelationship = {
  foreignKeyName: string;
  columns: string[];
  isOneToOne?: boolean;
  referencedRelation: string;
  referencedColumns: string[];
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: Profile;
        Insert: {
          id: string;
          username: string;
          avatar_url?: string | null;
          banner_url?: string | null;
          is_admin?: boolean;
          status?: UserStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          username?: string;
          avatar_url?: string | null;
          banner_url?: string | null;
          status?: UserStatus;
          updated_at?: string;
        };
        Relationships: EmptyRelationship[];
      };
      channels: {
        Row: Channel;
        Insert: {
          id?: string;
          name: string;
          type?: ChannelType;
          position?: number;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          name?: string;
          type?: ChannelType;
          position?: number;
        };
        Relationships: EmptyRelationship[];
      };
      messages: {
        Row: Message;
        Insert: {
          id?: string;
          channel_id: string;
          user_id: string;
          content?: string | null;
          media_url?: string | null;
          media_type?: MediaType | null;
          client_nonce?: string | null;
          created_at?: string;
          updated_at?: string | null;
        };
        Update: {
          content?: string | null;
          updated_at?: string | null;
        };
        Relationships: EmptyRelationship[];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_member: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      verify_and_join_server: {
        Args: {
          p_username: string;
          p_password: string;
        };
        Returns: Profile;
      };
      update_server_password: {
        Args: {
          p_new_password: string;
        };
        Returns: undefined;
      };
    };
  };
};
