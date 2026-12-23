export type ScreenStreamStatus =
  | 'pending'
  | 'signaling'
  | 'webrtc_live'
  | 'fallback_live'
  | 'closed';

export interface IceCandidatePayload {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
}

export interface SdpPayload {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface ScreenViewSessionRecord {
  id: string;
  computer_id: string;
  status: ScreenStreamStatus;
  offer_sdp: SdpPayload | null;
  answer_sdp: SdpPayload | null;
  pc_ice_candidates: IceCandidatePayload[];
  admin_ice_candidates: IceCandidatePayload[];
  fallback_frame_data: string | null;
  fallback_frame_seq: number;
  requested_at: string;
  heartbeat_at: string;
  closed_at: string | null;
}

export interface ScreenComputerSummary {
  id: string;
  pc_name: string;
  status: 'online' | 'offline' | 'locked';
  student_id: string | null;
  student_name: string | null;
  student_roll_no: string | null;
}

export interface ScreenStreamRepository {
  listComputersWithStudent(): Promise<ScreenComputerSummary[]>;
  findComputerById(computerId: string): Promise<ScreenComputerSummary | null>;
  findActiveSession(computerId?: string): Promise<ScreenViewSessionRecord | null>;
  findById(id: string): Promise<ScreenViewSessionRecord | null>;
  closeAllActiveSessions(nowIso: string): Promise<number>;
  closeStaleSessions(cutoffIso: string, nowIso: string): Promise<number>;
  createSession(computerId: string, nowIso: string): Promise<ScreenViewSessionRecord>;
  updateSession(
    id: string,
    patch: {
      status?: ScreenStreamStatus;
      offer_sdp?: SdpPayload | null;
      answer_sdp?: SdpPayload | null;
      pc_ice_candidates?: IceCandidatePayload[];
      admin_ice_candidates?: IceCandidatePayload[];
      fallback_frame_data?: string | null;
      fallback_frame_seq?: number;
      heartbeat_at?: string;
      closed_at?: string | null;
    }
  ): Promise<ScreenViewSessionRecord | null>;
  writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void>;
}
