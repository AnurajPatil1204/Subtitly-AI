import React from 'react';
import {
  Download,
  Film,
  FileText,
  FileCode,
  CheckCircle2,
  Loader2,
  Sparkles,
  ExternalLink
} from 'lucide-react';

interface DownloadSectionProps {
  onRenderVideo: () => void;
  isRendering: boolean;
  renderedDownloadUrl: string | null;
  onDownloadSubtitles: (format: 'srt' | 'vtt' | 'txt') => void;
  hasSegments: boolean;
}

export const DownloadSection: React.FC<DownloadSectionProps> = ({
  onRenderVideo,
  isRendering,
  renderedDownloadUrl,
  onDownloadSubtitles,
  hasSegments
}) => {
  return (
    <div className="download-section">
      <h3 className="download-title">
        Export & <span className="text-gradient">Download Video</span>
      </h3>
      <p className="download-description">
        Permanently burn synchronized subtitles into your video frames using server-side FFmpeg,
        or export standalone subtitle and transcript files.
      </p>

      {/* Main Video Burn-in Action */}
      <div className="download-btn-group download-main-group">
        <button
          onClick={onRenderVideo}
          disabled={!hasSegments || isRendering}
          className="btn btn-primary btn-lg download-main-btn"
          style={renderedDownloadUrl ? { background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)' } : {}}
          title="Burn subtitles permanently into video frames using server-side FFmpeg and download the completed MP4"
        >
          {isRendering ? (
            <>
              <Loader2 size={20} className="spinner" />
              <span>Burning Subtitles into Frames with FFmpeg...</span>
            </>
          ) : (
            <>
              <Film size={20} />
              <span>Download Video with Subtitles</span>
              {renderedDownloadUrl && <CheckCircle2 size={18} style={{ marginLeft: '4px' }} />}
            </>
          )}
        </button>

        {renderedDownloadUrl && !isRendering && (
          <div style={{ marginTop: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: '#34d399' }}>
            <CheckCircle2 size={15} />
            <span>Subtitles permanently burned into video frames. Ready for playback!</span>
          </div>
        )}
      </div>

      {/* Secondary Subtitle File Downloads */}
      <div className="sub-downloads-row">
        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          Export Subtitles:
        </span>

        <button
          onClick={() => onDownloadSubtitles('srt')}
          disabled={!hasSegments}
          className="btn btn-secondary btn-sm"
          title="Download SubRip format subtitle file"
        >
          <FileCode size={15} />
          <span>Download SRT (.srt)</span>
        </button>

        <button
          onClick={() => onDownloadSubtitles('vtt')}
          disabled={!hasSegments}
          className="btn btn-secondary btn-sm"
          title="Download WebVTT format subtitle file"
        >
          <FileCode size={15} />
          <span>Download VTT (.vtt)</span>
        </button>

        <button
          onClick={() => onDownloadSubtitles('txt')}
          disabled={!hasSegments}
          className="btn btn-secondary btn-sm"
          title="Download formatted plain-text transcript"
        >
          <FileText size={15} />
          <span>Download Transcript (.txt)</span>
        </button>
      </div>
    </div>
  );
};
