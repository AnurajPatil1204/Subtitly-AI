export interface SubtitleSegment {
  id?: string;
  start: number;
  end: number;
  text: string;
}

export interface SubtitleStyle {
  fontSize: number; // in pt/px
  fontColor: string; // hex #FFFFFF
  backgroundColor: string; // hex #000000
  backgroundOpacity: number; // 0 to 1
  position: 'bottom' | 'middle' | 'top';
  fontFamily: string;
}

export type StageId = 
  | 'upload' 
  | 'extract' 
  | 'transcribe' 
  | 'translate' 
  | 'sync' 
  | 'preview' 
  | 'render';

export interface PipelineStage {
  id: StageId;
  label: string;
  description: string;
  status: 'idle' | 'running' | 'completed' | 'error' | 'skipped';
  detail?: string;
}

export interface VideoMetadata {
  jobId: string;
  filename: string;
  originalName: string;
  size: number;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  videoUrl: string;
  accessToken?: string;
}

export interface LanguageOption {
  code: string;
  name: string;
  nativeName?: string;
  badge?: string;
}

export interface GeminiStatus {
  connected: boolean;
}
