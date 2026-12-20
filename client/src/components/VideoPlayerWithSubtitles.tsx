import React, { useRef, useState, useEffect } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize,
  Gauge
} from 'lucide-react';
import { SubtitleSegment, SubtitleStyle } from '../types';
import { formatDuration } from '../utils/subtitleUtils';

interface VideoPlayerProps {
  videoUrl: string;
  segments: SubtitleSegment[];
  style: SubtitleStyle;
  currentTime: number;
  onTimeUpdate: (time: number) => void;
  videoRef: React.RefObject<HTMLVideoElement>;
}

export const VideoPlayerWithSubtitles: React.FC<VideoPlayerProps> = ({
  videoUrl,
  segments,
  style,
  currentTime,
  onTimeUpdate,
  videoRef
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const containerRef = useRef<HTMLDivElement>(null);

  // Active subtitle segment matching current playback time
  const activeSegment = segments.find(
    (seg) => seg && currentTime >= seg.start && currentTime <= seg.end
  );

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
    } else {
      videoRef.current.play();
    }
  };

  const seekRelative = (deltaSeconds: number) => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = Math.max(
      0,
      Math.min(videoRef.current.duration || 0, videoRef.current.currentTime + deltaSeconds)
    );
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!videoRef.current) return;
    const newTime = parseFloat(e.target.value);
    videoRef.current.currentTime = newTime;
    onTimeUpdate(newTime);
  };

  const toggleMute = () => {
    if (!videoRef.current) return;
    videoRef.current.muted = !isMuted;
    setIsMuted(!isMuted);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!videoRef.current) return;
    const val = parseFloat(e.target.value);
    videoRef.current.volume = val;
    setVolume(val);
    if (val === 0) {
      setIsMuted(true);
    } else if (isMuted) {
      setIsMuted(false);
    }
  };

  const cycleSpeed = () => {
    if (!videoRef.current) return;
    const speeds = [0.75, 1, 1.25, 1.5, 2];
    const nextIdx = (speeds.indexOf(playbackSpeed) + 1) % speeds.length;
    const nextSpeed = speeds[nextIdx];
    videoRef.current.playbackRate = nextSpeed;
    setPlaybackSpeed(nextSpeed);
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch((err) => console.error(err));
    } else {
      document.exitFullscreen().catch((err) => console.error(err));
    }
  };

  // Convert hex color to rgba for preview background
  const getBackgroundRgba = (hex: string, alpha: number) => {
    if (!hex) return 'rgba(0,0,0,0.6)';
    let clean = hex.replace('#', '');
    if (clean.length === 3) clean = clean.split('').map((c) => c + c).join('');
    const r = parseInt(clean.substring(0, 2), 16) || 0;
    const g = parseInt(clean.substring(2, 4), 16) || 0;
    const b = parseInt(clean.substring(4, 6), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  return (
    <div className="player-panel">
      {/* Video Viewport Container */}
      <div className="video-container" ref={containerRef}>
        <video
          ref={videoRef}
          src={videoUrl}
          className="video-element"
          playsInline
          onTimeUpdate={() => {
            if (videoRef.current) {
              onTimeUpdate(videoRef.current.currentTime);
            }
          }}
          onLoadedMetadata={() => {
            if (videoRef.current) {
              setDuration(videoRef.current.duration || 0);
            }
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onClick={togglePlay}
        />

        {/* Synchronized Subtitle Overlay */}
        {activeSegment && activeSegment.text.trim() && (
          <div className={`subtitle-overlay-box pos-${style.position || 'bottom'}`}>
            <span
              className="subtitle-rendered-text"
              style={{
                fontSize: `${style.fontSize || 22}px`,
                fontFamily: style.fontFamily || 'Arial, sans-serif',
                color: style.fontColor || '#ffffff',
                backgroundColor: getBackgroundRgba(
                  style.backgroundColor || '#000000',
                  style.backgroundOpacity ?? 0.65
                ),
                boxShadow: style.backgroundOpacity > 0 ? '0 2px 8px rgba(0,0,0,0.4)' : 'none'
              }}
            >
              {activeSegment.text}
            </span>
          </div>
        )}
      </div>

      {/* Custom Control Bar */}
      <div className="custom-controls-bar">
        {/* Play/Pause */}
        <button
          onClick={togglePlay}
          className="control-btn"
          title={isPlaying ? 'Pause' : 'Play'}
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? <Pause size={18} /> : <Play size={18} />}
        </button>

        {/* -5s Seek */}
        <button
          onClick={() => seekRelative(-5)}
          className="control-btn"
          title="Rewind 5 seconds"
          aria-label="Rewind 5 seconds"
        >
          <RotateCcw size={16} />
        </button>

        {/* +5s Seek */}
        <button
          onClick={() => seekRelative(5)}
          className="control-btn"
          title="Forward 5 seconds"
          aria-label="Forward 5 seconds"
        >
          <RotateCw size={16} />
        </button>

        {/* Timeline Slider */}
        <input
          type="range"
          min="0"
          max={duration || 100}
          step="0.05"
          value={currentTime}
          onChange={handleSeek}
          className="timeline-slider"
          aria-label="Video timeline"
        />

        {/* Timecode */}
        <span className="timecode-display">
          {formatDuration(currentTime)} / {formatDuration(duration)}
        </span>

        {/* Mute / Volume */}
        <button
          onClick={toggleMute}
          className="control-btn"
          title={isMuted ? 'Unmute' : 'Mute'}
          aria-label="Volume toggle"
        >
          {isMuted || volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>

        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={isMuted ? 0 : volume}
          onChange={handleVolumeChange}
          className="volume-slider"
          aria-label="Volume level"
        />

        {/* Speed */}
        <button
          onClick={cycleSpeed}
          className="control-btn speed-btn"
          title="Playback speed"
        >
          {playbackSpeed}x
        </button>

        {/* Fullscreen */}
        <button
          onClick={toggleFullscreen}
          className="control-btn"
          title="Toggle Fullscreen"
          aria-label="Fullscreen"
        >
          <Maximize size={16} />
        </button>
      </div>
    </div>
  );
};
