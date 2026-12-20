import React, { useRef, useState } from 'react';
import { UploadCloud, FileVideo, CheckCircle2, AlertCircle, X, Sparkles, Loader2 } from 'lucide-react';
import { VideoMetadata } from '../types';
import { formatFileSize, formatDuration } from '../utils/subtitleUtils';

interface UploadAreaProps {
  currentVideo: VideoMetadata | null;
  onVideoUploaded: (video: VideoMetadata) => void;
  onClearVideo: () => void;
  isUploading: boolean;
  uploadProgress: number;
  onUploadStart: (file: File) => void;
  onLoadSample: (sampleName: 'dialogue' | 'presentation') => void;
}

export const UploadArea: React.FC<UploadAreaProps> = ({
  currentVideo,
  onVideoUploaded,
  onClearVideo,
  isUploading,
  uploadProgress,
  onUploadStart,
  onLoadSample
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const MAX_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB

  const validateAndHandleFile = (file: File) => {
    setErrorMessage(null);

    // Validate size
    if (file.size > MAX_SIZE_BYTES) {
      setErrorMessage(`File is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 200 MB.`);
      return;
    }

    // Validate extension / MIME
    const allowedExtensions = ['.mp4', '.mov', '.webm', '.mkv'];
    const fileNameLower = file.name.toLowerCase();
    const hasValidExt = allowedExtensions.some(ext => fileNameLower.endsWith(ext));
    const hasValidMime = file.type.startsWith('video/') || file.type === '';

    if (!hasValidExt && !hasValidMime) {
      setErrorMessage('Unsupported file format. Please upload an MP4, MOV, WEBM, or MKV video.');
      return;
    }

    onUploadStart(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      validateAndHandleFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      validateAndHandleFile(e.target.files[0]);
    }
  };

  return (
    <div className="upload-container">
      {/* Error alert */}
      {errorMessage && (
        <div style={{ marginBottom: '1.25rem', padding: '0.85rem 1.25rem', borderRadius: '10px', background: 'rgba(244, 63, 94, 0.12)', border: '1px solid rgba(244, 63, 94, 0.3)', color: '#fda4af', display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.9rem' }}>
          <AlertCircle size={18} style={{ color: '#f43f5e', flexShrink: 0 }} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* When video is already uploaded and selected */}
      {currentVideo ? (
        <div className="video-info-banner">
          <div className="video-info-left">
            <div className="video-info-icon">
              <FileVideo size={24} />
            </div>
            <div className="video-info-details">
              <h4>{currentVideo.originalName}</h4>
              <div className="video-meta-tags">
                <span>{formatFileSize(currentVideo.size)}</span>
                <span>•</span>
                <span>Duration: {formatDuration(currentVideo.duration)}</span>
                {currentVideo.width > 0 && (
                  <>
                    <span>•</span>
                    <span>{currentVideo.width}x{currentVideo.height}</span>
                  </>
                )}
                <span>•</span>
                <span style={{ color: '#34d399', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <CheckCircle2 size={13} /> Audio verified
                </span>
              </div>
            </div>
          </div>
          <button 
            onClick={onClearVideo}
            className="btn btn-outline btn-sm"
            style={{ color: '#f43f5e', borderColor: 'rgba(244, 63, 94, 0.3)' }}
          >
            <X size={15} />
            <span>Change Video</span>
          </button>
        </div>
      ) : (
        /* Dropzone area */
        <div>
          <div
            className={`upload-dropzone ${isDragging ? 'dragging' : ''}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv"
              style={{ display: 'none' }}
              disabled={isUploading}
            />

            <div className="upload-icon-circle">
              {isUploading ? (
                <Loader2 size={34} className="spinner" />
              ) : (
                <UploadCloud size={34} />
              )}
            </div>

            <h3 className="upload-title">
              {isUploading ? 'Uploading Video to Server...' : 'Drag & drop your video here'}
            </h3>
            
            <p className="upload-subtitle">
              {isUploading ? 'Validating streams and preparing audio extraction...' : 'or click to browse from your device'}
            </p>

            <div className="upload-meta-pills">
              <span className="meta-pill">MP4, MOV, WEBM, MKV</span>
              <span className="meta-pill">Max 200 MB</span>
              <span className="meta-pill">Audio Track Required</span>
            </div>
          </div>

          {/* Real upload progress bar */}
          {isUploading && (
            <div className="progress-container">
              <div className="progress-header">
                <span>Uploading to Backend...</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="progress-track">
                <div 
                  className="progress-fill" 
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Quick Sample Video Loader Buttons */}
          {!isUploading && (
            <div className="sample-videos-bar">
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                No video file handy? Try a sample:
              </span>
              <button 
                type="button"
                className="sample-btn"
                onClick={() => onLoadSample('dialogue')}
              >
                <Sparkles size={14} style={{ color: '#8b5cf6' }} />
                <span>Tutorial Dialogue (7s)</span>
              </button>
              <button 
                type="button"
                className="sample-btn"
                onClick={() => onLoadSample('presentation')}
              >
                <Sparkles size={14} style={{ color: '#06b6d4' }} />
                <span>Presentation Speech (6s)</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
