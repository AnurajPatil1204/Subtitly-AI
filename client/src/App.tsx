import React, { useState, useEffect, useRef, useCallback } from 'react';
import { IntroSplash } from './components/IntroSplash';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { UploadArea } from './components/UploadArea';
import { LanguageSelector } from './components/LanguageSelector';
import { ProcessingPipeline } from './components/ProcessingPipeline';
import { VideoPlayerWithSubtitles } from './components/VideoPlayerWithSubtitles';
import { SubtitleEditor } from './components/SubtitleEditor';
import { SubtitleStyler } from './components/SubtitleStyler';
import { DownloadSection } from './components/DownloadSection';
import { FeaturesSection } from './components/FeaturesSection';
import { HowItWorksSection } from './components/HowItWorksSection';
import { SupportedLanguagesSection } from './components/SupportedLanguagesSection';
import { Footer } from './components/Footer';
import { Modal } from './components/Modals';

import {
  VideoMetadata,
  SubtitleSegment,
  SubtitleStyle,
  PipelineStage,
  GeminiStatus
} from './types';
import {
  generateSRT,
  generateVTT,
  generateTXT,
  downloadBlob
} from './utils/subtitleUtils';
import { CheckCircle2, AlertCircle } from 'lucide-react';

const INITIAL_STAGES: PipelineStage[] = [
  { id: 'upload', label: '1. Video Upload', description: 'Validate video & audio streams', status: 'idle' },
  { id: 'extract', label: '2. Audio Extraction', description: 'Extract audio with FFmpeg', status: 'idle' },
  { id: 'transcribe', label: '3. AI Speech-to-Text', description: 'Transcribe speech with timestamps', status: 'idle' },
  { id: 'translate', label: '4. Translation', description: 'Translate to target language', status: 'idle' },
  { id: 'sync', label: '5. Sync & Align', description: 'Validate and order timestamps', status: 'idle' },
  { id: 'preview', label: '6. Subtitle Preview', description: 'Interactive player ready', status: 'idle' },
  { id: 'render', label: '7. Video Rendering', description: 'Burn subtitles with FFmpeg', status: 'idle' }
];

const TECHNICAL_LEAK_PATTERN =
  /\b(gemini|google|resource_exhausted|quota|rate[_ -]?limit|http\s*\d{3}|ffmpeg|ffprobe|enoent|econnrefused|econnreset|syntaxerror|typeerror|stack|localhost:\d+|127\.0\.0\.1|aizasy)\b|[a-z]:\\|\/api\//i;

function isNetworkFailure(err: any): boolean {
  const msg = String(err?.message || '');
  return (
    err?.name === 'TypeError' &&
    /failed to fetch|networkerror|load failed|network request failed/i.test(msg)
  );
}

function toFriendlyErrorMessage(err: any, fallbackMessage: string): string {
  if (isNetworkFailure(err)) {
    return 'Connection problem. Please check your internet connection and try again.';
  }
  if (err?.fromServer && typeof err?.message === 'string' && err.message.trim()) {
    const candidate = err.message.trim();
    if (!TECHNICAL_LEAK_PATTERN.test(candidate)) {
      return candidate;
    }
  }
  return fallbackMessage;
}

async function parseResponseJsonSafe(res: Response): Promise<any> {
  try {
    const rawText = await res.text();
    return rawText ? JSON.parse(rawText) : {};
  } catch {
    return {};
  }
}

export const App: React.FC = () => {
  // Theme state
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('subtitly-theme') as 'dark' | 'light') || 'dark';
  });

  // Server & Gemini Status
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatus | null>(null);

  // Video & Upload State
  const [currentVideo, setCurrentVideo] = useState<VideoMetadata | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Processing & Language settings
  const [spokenLanguage, setSpokenLanguage] = useState('auto');
  const [subtitleLanguage, setSubtitleLanguage] = useState('auto');
  const [subtitleMode, setSubtitleMode] = useState<'cleaned' | 'verbatim'>('cleaned');
  const [isProcessing, setIsProcessing] = useState(false);
  const [pipelineStages, setPipelineStages] = useState<PipelineStage[]>(INITIAL_STAGES);
  const [pipelineError, setPipelineError] = useState<string | null>(null);

  // Subtitles
  const [segments, setSegments] = useState<SubtitleSegment[]>([]);
  const [originalSegments, setOriginalSegments] = useState<SubtitleSegment[]>([]);
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);

  // Subtitle Custom Style
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>({
    fontSize: 22,
    fontColor: '#FFFFFF',
    backgroundColor: '#000000',
    backgroundOpacity: 0.65,
    position: 'bottom',
    fontFamily: 'Arial'
  });

  // Video Playback
  const [currentTime, setCurrentTime] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const isProcessingRef = useRef(false);
  const isRenderingRef = useRef(false);

  // Rendering & Download
  const [isRendering, setIsRendering] = useState(false);
  const [renderedDownloadUrl, setRenderedDownloadUrl] = useState<string | null>(null);

  // Toast notifications
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Modals
  const [modalType, setModalType] = useState<'privacy' | 'terms' | 'contact' | null>(null);

  // Intro Splash Screen
  const [showIntro, setShowIntro] = useState(true);
  const handleIntroComplete = useCallback(() => {
    setShowIntro(false);
  }, []);

  // Apply Theme
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('subtitly-theme', theme);
  }, [theme]);

  // Fetch Server & Gemini Connection Status on load
  useEffect(() => {
    const checkStatus = async () => {
      try {
        const res = await fetch('/api/status');
        const data = await res.json();
        if (data.gemini) {
          setGeminiStatus(data.gemini);
        }
      } catch {
        setGeminiStatus({
          connected: false
        });
      }
    };
    checkStatus();
  }, []);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  const handleToggleTheme = () => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  };

  const scrollToWorkspace = () => {
    document.getElementById('workspace')?.scrollIntoView({ behavior: 'smooth' });
  };

  const scrollToFeatures = () => {
    document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' });
  };

  // Upload Video File with real progress
  const handleUploadStart = (file: File) => {
    setIsUploading(true);
    setUploadProgress(0);
    setPipelineError(null);
    setRenderedDownloadUrl(null);
    setSegments([]);

    const formData = new FormData();
    formData.append('video', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        const percent = Math.round((e.loaded / e.total) * 100);
        setUploadProgress(percent);
      }
    };

    xhr.onload = () => {
      setIsUploading(false);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data: VideoMetadata = JSON.parse(xhr.responseText);
          setCurrentVideo(data);
          updateStageStatus('upload', 'completed');
          showToast(`"${file.name}" uploaded and validated successfully!`, 'success');
        } catch {
          const msg = 'Unable to upload your video. Please try again.';
          setPipelineError(msg);
          showToast(msg, 'error');
        }
      } else {
        try {
          const errData = JSON.parse(xhr.responseText);
          const msg = toFriendlyErrorMessage(
            { message: errData?.error, fromServer: Boolean(errData?.error) },
            'Unable to upload your video. Please try again.'
          );
          setPipelineError(msg);
          showToast(msg, 'error');
        } catch {
          const msg = 'Unable to upload your video. Please try again.';
          setPipelineError(msg);
          showToast(msg, 'error');
        }
      }
    };

    xhr.onerror = () => {
      setIsUploading(false);
      const msg = 'Connection problem. Please check your internet connection and try again.';
      setPipelineError(msg);
      showToast(msg, 'error');
    };

    xhr.send(formData);
  };

  // Load sample video
  const handleLoadSample = async (sampleName: 'dialogue' | 'presentation') => {
    setIsUploading(true);
    setUploadProgress(50);
    setPipelineError(null);
    setRenderedDownloadUrl(null);
    setSegments([]);

    try {
      const res = await fetch('/api/sample-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sampleName })
      });
      const data = await parseResponseJsonSafe(res);
      if (!res.ok) {
        const err: any = new Error(data.error || 'Unable to load the sample video. Please try again.');
        err.fromServer = Boolean(data.error);
        throw err;
      }

      setUploadProgress(100);
      setIsUploading(false);
      setCurrentVideo(data);
      updateStageStatus('upload', 'completed');
      showToast(`Sample video (${data.originalName}) loaded!`, 'success');
    } catch (err: any) {
      setIsUploading(false);
      const msg = toFriendlyErrorMessage(err, 'Unable to load the sample video. Please try again.');
      setPipelineError(msg);
      showToast(msg, 'error');
    }
  };

  const handleClearVideo = () => {
    setCurrentVideo(null);
    setSegments([]);
    setOriginalSegments([]);
    setRenderedDownloadUrl(null);
    setPipelineStages(INITIAL_STAGES);
    setPipelineError(null);
  };

  // Helper to update pipeline stage
  const updateStageStatus = (stageId: string, status: 'idle' | 'running' | 'completed' | 'error') => {
    setPipelineStages(prev =>
      prev.map(stage => (stage.id === stageId ? { ...stage, status } : stage))
    );
  };

  // Run AI Processing Pipeline
  const handleGenerateSubtitles = async () => {
    if (!currentVideo) {
      showToast('Please upload a video first.', 'error');
      return;
    }

    if (isProcessingRef.current) {
      return;
    }

    isProcessingRef.current = true;
    setIsProcessing(true);
    setPipelineError(null);
    setRenderedDownloadUrl(null);

    // Reset stages after upload; start with audio extraction running
    setPipelineStages(prev =>
      prev.map(s => {
        if (s.id === 'upload') return s;
        if (s.id === 'extract') return { ...s, status: 'running' };
        return { ...s, status: 'idle' };
      })
    );

    let lastKnownStage: 'extract' | 'transcribe' | 'translate' = 'extract';
    let pollingCancelled = false;

    const applyBackendStage = (stage: string) => {
      if (pollingCancelled) return;
      if (stage === 'extract') {
        lastKnownStage = 'extract';
        setPipelineStages(prev =>
          prev.map(s => {
            if (s.id === 'upload') return s;
            if (s.id === 'extract') return { ...s, status: 'running' };
            return { ...s, status: 'idle' };
          })
        );
      } else if (stage === 'transcribe') {
        lastKnownStage = 'transcribe';
        setPipelineStages(prev =>
          prev.map(s => {
            if (s.id === 'upload' || s.id === 'extract') return { ...s, status: 'completed' };
            if (s.id === 'transcribe') return { ...s, status: 'running' };
            return { ...s, status: 'idle' };
          })
        );
      } else if (stage === 'translate') {
        lastKnownStage = 'translate';
        setPipelineStages(prev =>
          prev.map(s => {
            if (s.id === 'upload' || s.id === 'extract' || s.id === 'transcribe') {
              return { ...s, status: 'completed' };
            }
            if (s.id === 'translate') return { ...s, status: 'running' };
            return { ...s, status: 'idle' };
          })
        );
      }
    };

    const authHeaders: Record<string, string> = {};
    if (currentVideo.accessToken) {
      authHeaders['X-Job-Token'] = currentVideo.accessToken;
    }

    const pollTimer = window.setInterval(async () => {
      if (pollingCancelled) return;
      try {
        const statusRes = await fetch(
          `/api/process/status/${encodeURIComponent(currentVideo.jobId)}`,
          { headers: authHeaders }
        );
        if (!statusRes.ok || pollingCancelled) return;
        const statusData = await statusRes.json();
        if (statusData.stage === 'extract' || statusData.stage === 'transcribe' || statusData.stage === 'translate') {
          applyBackendStage(statusData.stage);
        }
      } catch {
        // Ignore transient status poll failures while /api/process is running
      }
    }, 400);

    try {
      // Call Backend API (handles extraction -> transcription -> conditional translation)
      const res = await fetch('/api/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          jobId: currentVideo.jobId,
          spokenLanguage,
          subtitleLanguage,
          mode: subtitleMode
        })
      });

      const data = await parseResponseJsonSafe(res);

      if (!res.ok) {
        const err: any = new Error(data.error || 'Something went wrong while processing your video. Please try again later.');
        err.fromServer = Boolean(data.error);
        err.failedStage = data.failedStage || lastKnownStage;
        throw err;
      }

      pollingCancelled = true;
      window.clearInterval(pollTimer);

      const wasTranslated = Boolean(data.translated);

      // Mark Extract, Transcribe, and Translate (completed or skipped)
      setPipelineStages(prev =>
        prev.map(s => {
          if (s.id === 'upload' || s.id === 'extract' || s.id === 'transcribe') {
            return { ...s, status: 'completed' };
          }
          if (s.id === 'translate') {
            return { ...s, status: wasTranslated ? 'completed' : 'skipped' };
          }
          if (s.id === 'sync') {
            return { ...s, status: 'running' };
          }
          return s;
        })
      );

      await new Promise(r => setTimeout(r, 200));

      // Set Subtitle Data
      setSegments(data.segments || []);
      setOriginalSegments(data.originalSegments || data.segments || []);
      setDetectedLanguage(data.detectedLanguage || null);

      // Mark Sync & Preview completed
      setPipelineStages(prev =>
        prev.map(s =>
          s.id === 'sync' || s.id === 'preview' ? { ...s, status: 'completed' } : s
        )
      );

      showToast(`AI Subtitles generated successfully (${(data.segments || []).length} segments)!`, 'success');
    } catch (err: any) {
      pollingCancelled = true;
      window.clearInterval(pollTimer);

      const failedStage = err.failedStage || lastKnownStage || 'transcribe';
      const stageOrder = ['upload', 'extract', 'transcribe', 'translate', 'sync', 'preview', 'render'];
      const failedIdx = stageOrder.indexOf(failedStage);

      setPipelineStages(prev =>
        prev.map(s => {
          if (s.id === 'upload') return s;
          const idx = stageOrder.indexOf(s.id);
          if (idx < failedIdx) return { ...s, status: 'completed' };
          if (idx === failedIdx) return { ...s, status: 'error' };
          return { ...s, status: 'skipped' };
        })
      );

      const friendlyMsg = toFriendlyErrorMessage(
        err,
        'Something went wrong while processing your video. Please try again later.'
      );
      setPipelineError(friendlyMsg);
      showToast(friendlyMsg, 'error');
    } finally {
      pollingCancelled = true;
      window.clearInterval(pollTimer);
      isProcessingRef.current = false;
      setIsProcessing(false);
    }
  };

  // Subtitle Editing Handlers
  const handleUpdateSegment = (index: number, updated: Partial<SubtitleSegment>) => {
    setRenderedDownloadUrl(null); // Invalidate previous render cache
    setSegments(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], ...updated };
      return copy;
    });
  };

  const handleAddSegment = () => {
    setRenderedDownloadUrl(null);
    const lastSeg = segments[segments.length - 1];
    const newStart = lastSeg ? lastSeg.end + 0.5 : 0;
    const newEnd = newStart + 2.5;

    const newSeg: SubtitleSegment = {
      id: `seg_${Date.now()}`,
      start: Number(newStart.toFixed(2)),
      end: Number(newEnd.toFixed(2)),
      text: 'New subtitle dialogue...'
    };

    setSegments(prev => [...prev, newSeg]);
    showToast('New subtitle segment added.', 'success');
  };

  const handleDeleteSegment = (index: number) => {
    setRenderedDownloadUrl(null);
    setSegments(prev => prev.filter((_, i) => i !== index));
    showToast('Segment removed.', 'success');
  };

  const handleRestoreOriginal = () => {
    if (originalSegments.length > 0) {
      setRenderedDownloadUrl(null);
      setSegments(JSON.parse(JSON.stringify(originalSegments)));
      showToast('Reverted all edits back to AI-generated text.', 'success');
    }
  };

  const handleSeekTo = (seconds: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = seconds;
      setCurrentTime(seconds);
      videoRef.current.play().catch(() => { });
    }
  };

  // Helper to trigger browser download
  const triggerBrowserDownload = (url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // Render Video with FFmpeg Subtitle Burn-In and automatically download
  const handleRenderVideo = async () => {
    if (!currentVideo || segments.length === 0) {
      showToast('No video or subtitles ready to render.', 'error');
      return;
    }

    if (isRenderingRef.current) {
      return;
    }

    const cleanName = currentVideo.originalName.replace(/\.[^/.]+$/, '');
    const finalDownloadName = `${cleanName}_subtitled.mp4`;

    // If already rendered with current subtitles and styles, download immediately
    if (renderedDownloadUrl) {
      triggerBrowserDownload(renderedDownloadUrl, finalDownloadName);
      showToast('Downloading subtitled MP4 video...', 'success');
      return;
    }

    isRenderingRef.current = true;
    setIsRendering(true);
    updateStageStatus('render', 'running');

    try {
      const renderHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (currentVideo.accessToken) {
        renderHeaders['X-Job-Token'] = currentVideo.accessToken;
      }

      const res = await fetch('/api/render', {
        method: 'POST',
        headers: renderHeaders,
        body: JSON.stringify({
          jobId: currentVideo.jobId,
          segments,
          style: subtitleStyle
        })
      });

      const data = await parseResponseJsonSafe(res);
      if (!res.ok) {
        const err: any = new Error(data.error || "We couldn't complete your video. Please try again later.");
        err.fromServer = Boolean(data.error);
        throw err;
      }

      setRenderedDownloadUrl(data.downloadUrl);
      updateStageStatus('render', 'completed');

      // Automatically trigger the download of the rendered video!
      triggerBrowserDownload(data.downloadUrl, finalDownloadName);
      showToast('Subtitles permanently embedded into video! Download started.', 'success');
    } catch (err: any) {
      updateStageStatus('render', 'error');
      const friendlyMsg = toFriendlyErrorMessage(err, "We couldn't complete your video. Please try again later.");
      setPipelineError(friendlyMsg);
      showToast(friendlyMsg, 'error');
    } finally {
      isRenderingRef.current = false;
      setIsRendering(false);
    }
  };

  // Download Standalone Subtitle Files (SRT, VTT, TXT)
  const handleDownloadSubtitles = (format: 'srt' | 'vtt' | 'txt') => {
    if (segments.length === 0) {
      showToast('No subtitle data available to export.', 'error');
      return;
    }

    const baseName = currentVideo ? currentVideo.originalName.replace(/\.[^/.]+$/, '') : 'subtitles';

    if (format === 'srt') {
      const content = generateSRT(segments);
      downloadBlob(content, `${baseName}_subtitles.srt`, 'application/x-subrip');
      showToast('SRT file downloaded.', 'success');
    } else if (format === 'vtt') {
      const content = generateVTT(segments);
      downloadBlob(content, `${baseName}_subtitles.vtt`, 'text/vtt');
      showToast('VTT file downloaded.', 'success');
    } else if (format === 'txt') {
      const content = generateTXT(segments);
      downloadBlob(content, `${baseName}_transcript.txt`, 'text/plain');
      showToast('Transcript downloaded.', 'success');
    }
  };

  return (
    <div className="app-layout">
      {/* Animated Intro Splash */}
      {showIntro && <IntroSplash onComplete={handleIntroComplete} />}

      {/* Toast Alert */}
      {toast && (
        <div className={`toast-banner ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>
          {toast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Navigation Bar */}
      <Navbar
        theme={theme}
        onToggleTheme={handleToggleTheme}
        geminiStatus={geminiStatus}
        onGetStartedClick={scrollToWorkspace}
      />

      {/* Hero Section */}
      <Hero
        onGenerateClick={scrollToWorkspace}
        onExploreClick={scrollToFeatures}
      />

      {/* Studio Workspace Section */}
      <section id="workspace" className="workspace-section">
        <div className="container">
          <div className="workspace-card glass-panel">
            {/* Header */}
            <div style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.8rem' }}>
              <div>
                <span className="badge badge-primary" style={{ marginBottom: '0.5rem' }}>
                  Step 1 & 2 • Media & Settings
                </span>
                <h2 style={{ fontSize: '1.8rem', fontWeight: 800 }}>
                  Video Subtitle <span className="text-gradient">Workspace</span>
                </h2>
              </div>

              {detectedLanguage && (
                <div className="badge badge-success" style={{ fontSize: '0.85rem', padding: '0.4rem 0.9rem' }}>
                  Detected Spoken Language: <strong>{detectedLanguage}</strong>
                </div>
              )}
            </div>

            {/* Video Upload Area */}
            <UploadArea
              currentVideo={currentVideo}
              onVideoUploaded={(v) => {
                setCurrentVideo(v);
                updateStageStatus('upload', 'completed');
              }}
              onClearVideo={handleClearVideo}
              isUploading={isUploading}
              uploadProgress={uploadProgress}
              onUploadStart={handleUploadStart}
              onLoadSample={handleLoadSample}
            />

            {/* Language Selection & Mode Bar */}
            <LanguageSelector
              spokenLanguage={spokenLanguage}
              onSpokenLanguageChange={setSpokenLanguage}
              subtitleLanguage={subtitleLanguage}
              onSubtitleLanguageChange={setSubtitleLanguage}
              subtitleMode={subtitleMode}
              onSubtitleModeChange={setSubtitleMode}
              onGenerateClick={handleGenerateSubtitles}
              isProcessing={isProcessing}
              canProcess={!!currentVideo}
            />

            {/* AI Processing Engine Pipeline */}
            <ProcessingPipeline
              stages={pipelineStages}
              currentStageId={null}
              errorMessage={pipelineError}
            />

            {/* Subtitle Styler Bar (Appears when video is uploaded) */}
            {currentVideo && (
              <div style={{ marginTop: '2rem' }}>
                <h4 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.8rem' }}>
                  Subtitle Appearance Customizer
                </h4>
                <SubtitleStyler
                  style={subtitleStyle}
                  onChangeStyle={(up) => {
                    setRenderedDownloadUrl(null);
                    setSubtitleStyle(prev => ({ ...prev, ...up }));
                  }}
                />
              </div>
            )}

            {/* Interactive Player & Subtitle Editor (Active when video is uploaded) */}
            {currentVideo && (
              <div className="player-editor-layout">
                <VideoPlayerWithSubtitles
                  videoUrl={currentVideo.videoUrl}
                  segments={segments}
                  style={subtitleStyle}
                  currentTime={currentTime}
                  onTimeUpdate={setCurrentTime}
                  videoRef={videoRef}
                />

                <SubtitleEditor
                  segments={segments}
                  currentTime={currentTime}
                  onUpdateSegment={handleUpdateSegment}
                  onAddSegment={handleAddSegment}
                  onDeleteSegment={handleDeleteSegment}
                  onRestoreOriginal={handleRestoreOriginal}
                  onSeekTo={handleSeekTo}
                  hasOriginal={originalSegments.length > 0}
                />
              </div>
            )}

            {/* Download & Export Section */}
            {currentVideo && segments.length > 0 && (
              <DownloadSection
                onRenderVideo={handleRenderVideo}
                isRendering={isRendering}
                renderedDownloadUrl={renderedDownloadUrl}
                onDownloadSubtitles={handleDownloadSubtitles}
                hasSegments={segments.length > 0}
              />
            )}
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <FeaturesSection />

      {/* How It Works */}
      <HowItWorksSection />

      {/* Supported Languages Showcase */}
      <SupportedLanguagesSection />

      {/* Footer */}
      <Footer
        onOpenPrivacy={() => setModalType('privacy')}
        onOpenTerms={() => setModalType('terms')}
        onOpenContact={() => setModalType('contact')}
      />

      {/* Privacy Policy Modal */}
      <Modal
        isOpen={modalType === 'privacy'}
        onClose={() => setModalType(null)}
        title="Privacy Policy"
      >
        <p style={{ marginBottom: '1rem' }}>
          At Subtitly AI, your privacy and intellectual property are our top priorities.
        </p>
        <ul style={{ paddingLeft: '1.2rem', marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <li>Uploaded videos and audio extracts are processed in secure, isolated temporary server storage.</li>
          <li>We do not sell, rent, or use your private media for public model training.</li>
          <li>Temporary files (uploads and rendered MP4s) are automatically purged after 2 hours.</li>
          <li>All AI processing runs over secure server-side encrypted HTTPS connections.</li>
        </ul>
        <p>If you have any questions or data concerns, please contact our privacy team.</p>
      </Modal>

      {/* Terms of Service Modal */}
      <Modal
        isOpen={modalType === 'terms'}
        onClose={() => setModalType(null)}
        title="Terms of Service"
      >
        <p style={{ marginBottom: '1rem' }}>
          Welcome to Subtitly AI Studio. By using this service, you agree to the following terms:
        </p>
        <ul style={{ paddingLeft: '1.2rem', marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <li>You retain full ownership and copyright of the videos and audio you upload.</li>
          <li>You agree not to upload illegal, defamatory, or copyright-infringing content without authorization.</li>
          <li>AI transcription is provided on an as-is basis with high fidelity.</li>
          <li>Maximum single file upload limit is 200 MB per video.</li>
        </ul>
      </Modal>

      {/* Contact & Support Modal */}
      <Modal
        isOpen={modalType === 'contact'}
        onClose={() => setModalType(null)}
        title="Contact & Support"
      >
        <p style={{ marginBottom: '1rem' }}>
          Have questions, feedback, or need help with Subtitly AI Studio?
        </p>
        <div style={{ background: 'var(--bg-card)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-subtle)', marginBottom: '1rem' }}>
          <p><strong>Support:</strong> Please contact the project maintainer through the repository page.</p>
          <p><strong>Status:</strong> Check the service indicator in the navigation bar for live availability.</p>
        </div>
        <p>When reporting an issue, avoid sharing private videos or sensitive information.</p>
      </Modal>
    </div>
  );
};

export default App;
