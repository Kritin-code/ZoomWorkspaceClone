export interface Session {
  username: string | null;
  display_name: string;
  csrf_token: string;
}

export interface Preview {
  id: string;
  status: "scheduled" | "active" | "cancelled" | "ended";
  scheduled_at: string | null;
  is_demo: boolean;
}

export interface Meeting extends Preview {
  title: string;
  description: string;
  time_zone: string | null;
  duration_minutes: number | null;
  started_at: string | null;
  ended_at: string | null;
  cancelled_at: string | null;
  actual_seconds: number | null;
  is_host: boolean;
  invite_url: string | null;
}

export interface Participant {
  id: string;
  display_name: string;
  joined_at: string;
  is_self: boolean;
  is_host: boolean;
}

export interface Room {
  meeting: Meeting;
  participants: Participant[];
}

export interface Schedule {
  title: string;
  description: string;
  time_zone: string;
  local_start: string;
  duration_minutes: number;
}

export type Dashboard = Record<"upcoming" | "overdue" | "active" | "recent", Meeting[]>;

export interface Summary extends Meeting {
  attendee_count: number;
  visit_count: number;
}
