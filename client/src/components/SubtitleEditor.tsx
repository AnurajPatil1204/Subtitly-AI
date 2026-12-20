import React, { useState } from 'react';
import {
  Play,
  Trash2,
  Plus,
  RotateCcw,
  Search,
  AlertTriangle,
  Clock,
  Sparkles
} from 'lucide-react';
import { SubtitleSegment } from '../types';
import { formatTime, parseTime } from '../utils/subtitleUtils';

interface SubtitleEditorProps {
  segments: SubtitleSegment[];
  currentTime: number;
  onUpdateSegment: (index: number, updated: Partial<SubtitleSegment>) => void;
  onAddSegment: () => void;
  onDeleteSegment: (index: number) => void;
  onRestoreOriginal: () => void;
  onSeekTo: (seconds: number) => void;
  hasOriginal: boolean;
}

export const SubtitleEditor: React.FC<SubtitleEditorProps> = ({
  segments,
  currentTime,
  onUpdateSegment,
  onAddSegment,
  onDeleteSegment,
  onRestoreOriginal,
  onSeekTo,
  hasOriginal
}) => {
  const [filterQuery, setFilterQuery] = useState('');

  const filteredSegmentsWithIndex = segments
    .map((seg, index) => ({ seg, index }))
    .filter(({ seg }) =>
      !filterQuery || seg.text.toLowerCase().includes(filterQuery.toLowerCase())
    );

  return (
    <div className="editor-panel">
      {/* Editor Header */}
      <div className="editor-header">
        <div>
          <h4 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.2rem' }}>
            Interactive Subtitle Editor
          </h4>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {segments.length} segments • Real-time synchronization
          </span>
        </div>

        <div className="editor-actions">
          {hasOriginal && (
            <button
              onClick={onRestoreOriginal}
              className="btn btn-outline btn-sm"
              title="Revert all manual edits back to AI-generated subtitles"
            >
              <RotateCcw size={14} />
              <span>Restore AI</span>
            </button>
          )}

          <button
            onClick={onAddSegment}
            className="btn btn-secondary btn-sm"
            title="Add a new subtitle segment"
          >
            <Plus size={14} />
            <span>Add Segment</span>
          </button>
        </div>
      </div>

      {/* Search Filter Bar */}
      <div className="editor-search-bar">
        <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        <input
          type="text"
          placeholder="Filter subtitles by keyword..."
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          className="editor-search-input"
          aria-label="Filter subtitles by keyword"
        />
        {filterQuery && (
          <button type="button" onClick={() => setFilterQuery('')} style={{ fontSize: '0.75rem', color: 'var(--text-muted)', flexShrink: 0 }}>
            Clear
          </button>
        )}
      </div>

      {/* Scrollable Segment Cards List */}
      <div className="editor-scroll-area">
        {filteredSegmentsWithIndex.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
            <p>No subtitle segments match your filter.</p>
          </div>
        ) : (
          filteredSegmentsWithIndex.map(({ seg, index }) => {
            const isCurrentlyActive = currentTime >= seg.start && currentTime <= seg.end;
            const hasTimingError = seg.end <= seg.start;

            return (
              <div
                key={seg.id || `seg-${index}`}
                className={`segment-card ${isCurrentlyActive ? 'active-playback' : ''}`}
              >
                <div className="segment-card-header">
                  {/* Timestamp edit controls */}
                  <div className="timestamp-inputs">
                    <Clock size={13} style={{ color: 'var(--primary-light)' }} />
                    <input
                      type="text"
                      className="time-input"
                      value={formatTime(seg.start)}
                      onChange={(e) => {
                        const parsed = parseTime(e.target.value);
                        onUpdateSegment(index, { start: parsed });
                      }}
                      title="Start timestamp (MM:SS.ss)"
                    />
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>➔</span>
                    <input
                      type="text"
                      className="time-input"
                      value={formatTime(seg.end)}
                      onChange={(e) => {
                        const parsed = parseTime(e.target.value);
                        onUpdateSegment(index, { end: parsed });
                      }}
                      title="End timestamp (MM:SS.ss)"
                    />
                  </div>

                  {/* Actions for this segment */}
                  <div className="segment-actions">
                    <button
                      type="button"
                      onClick={() => onSeekTo(seg.start)}
                      className="control-btn segment-action-btn"
                      title="Play from this segment timestamp"
                      aria-label="Play from this segment timestamp"
                    >
                      <Play size={14} style={{ color: 'var(--primary-light)' }} />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteSegment(index)}
                      className="control-btn segment-action-btn segment-delete-btn"
                      title="Delete segment"
                      aria-label="Delete segment"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* Subtitle text textarea */}
                <textarea
                  className="segment-textarea"
                  value={seg.text}
                  onChange={(e) => onUpdateSegment(index, { text: e.target.value })}
                  placeholder="Enter subtitle dialogue..."
                  rows={2}
                />

                {/* Timing validation warning */}
                {hasTimingError && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#f43f5e', fontSize: '0.75rem' }}>
                    <AlertTriangle size={12} />
                    <span>End time must be greater than start time!</span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
