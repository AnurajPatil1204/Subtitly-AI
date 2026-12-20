const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');

const {
  probeVideo,
  extractAudio,
  burnSubtitles,
  cleanupOldFiles,
  terminateActiveProcesses,
  safeUnlink
} = require('./services/ffmpegService');
const {
  testGeminiConnection,
  transcribeAudio,
  translateSegments,
  validateAndAlignSegments,
  sanitizeErrorMessage
} = require('./services/geminiService');
const { toSRT, toVTT, toTXT, toASS } = require('./services/subtitleFormatter');
const {
  generateJobId,
  isValidJobId,
  parseVideoFilename,
  safeResolveInDir,
  createJobAccessToken,
  verifyJobAccessToken,
  extractTokenFromRequest,
  parseByteRangeHeader,
  sanitizeDownloadFilename,
  DEFAULT_TOKEN_TTL_MS
} = require('./services/security');

const app = express();
app.disable('x-powered-by');
const PORT = process.env.PORT || 5000;
const MAX_UPLOAD_SIZE = parseInt(process.env.MAX_UPLOAD_SIZE, 10) || 200 * 1024 * 1024; // 200 MB
const MAX_CONCURRENT_UPLOADS = Math.max(1, parseInt(process.env.MAX_CONCURRENT_UPLOADS, 10) || 5);
const FILE_RETENTION_MS = Math.max(60 * 1000, parseInt(process.env.FILE_RETENTION_MS, 10) || DEFAULT_TOKEN_TTL_MS);

// Directory setup (startup only)
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const OUTPUTS_DIR = path.join(__dirname, 'outputs');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(OUTPUTS_DIR)) fs.mkdirSync(OUTPUTS_DIR, { recursive: true });

// In-memory Job Metadata store, locks & active stream tracking
const jobs = new Map();
const activeProcessingJobs = new Set();
const activeRenderJobs = new Set();
const jobProcessingStatus = new Map();
const activeFileStreams = new Map(); // filename -> active stream count
let activeUploads = 0;

function incrementStreamCount(filename) {
  activeFileStreams.set(filename, (activeFileStreams.get(filename) || 0) + 1);
}

function decrementStreamCount(filename) {
  const next = (activeFileStreams.get(filename) || 0) - 1;
  if (next <= 0) {
    activeFileStreams.delete(filename);
  } else {
    activeFileStreams.set(filename, next);
  }
}

function isFileCurrentlyInUse(filename) {
  if (activeFileStreams.has(filename)) return true;
  for (const jobId of activeProcessingJobs) {
    if (filename.startsWith(`${jobId}.`) || filename.startsWith(`${jobId}_`)) return true;
  }
  for (const jobId of activeRenderJobs) {
    if (filename.startsWith(`${jobId}.`) || filename.startsWith(`${jobId}_`)) return true;
  }
  return false;
}

function pruneExpiredMemoryState() {
  const now = Date.now();
  for (const [jobId, job] of jobs.entries()) {
    if (activeProcessingJobs.has(jobId) || activeRenderJobs.has(jobId)) continue;
    if (now - (job.createdAt || 0) > FILE_RETENTION_MS) {
      jobs.delete(jobId);
      jobProcessingStatus.delete(jobId);
    }
  }
  for (const [jobId, st] of jobProcessingStatus.entries()) {
    if (activeProcessingJobs.has(jobId) || activeRenderJobs.has(jobId)) continue;
    if (!jobs.has(jobId) && now - (st.updatedAt || 0) > FILE_RETENTION_MS) {
      jobProcessingStatus.delete(jobId);
    }
  }
}

async function runMaintenanceSweep() {
  try {
    await cleanupOldFiles([UPLOADS_DIR, OUTPUTS_DIR], FILE_RETENTION_MS, isFileCurrentlyInUse);
    pruneExpiredMemoryState();
  } catch (err) {
    console.warn('[Cleanup] Maintenance sweep error:', sanitizeErrorMessage(err.message, process.env.GEMINI_API_KEY));
  }
}

// Security headers applied globally
app.use((req, res, next) => {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

// Middlewares
app.use(cors({
  origin: process.env.ALLOWED_ORIGIN ? process.env.ALLOWED_ORIGIN.split(',').map(s => s.trim()) : '*',
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Range', 'Authorization', 'X-Job-Token']
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

const allowedMimeTypes = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
  'video/mkv'
]);

const allowedExtensions = new Set(['.mp4', '.mov', '.webm', '.mkv']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.avi', '.mkv', '.webm', '.m4v', '.flv']);

// Multer Storage Configuration with cryptographically unique job IDs
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const safeExt = allowedExtensions.has(rawExt) ? rawExt : '.mp4';
    const uniqueId = generateJobId('video');
    cb(null, `${uniqueId}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_SIZE, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    const validExt = allowedExtensions.has(ext);
    // Require valid extension AND valid MIME (or generic binary/empty MIME for formats like .mkv on Windows)
    const validMime = allowedMimeTypes.has(mime) || mime === 'application/octet-stream' || mime === '';
    if (!validExt || !validMime) {
      const formatErr = new Error('Unsupported video format. Please upload an MP4, MOV, WEBM, or MKV file.');
      formatErr.isFormatError = true;
      return cb(formatErr);
    }
    cb(null, true);
  }
});

// Startup sweep + periodic cleanup every 15 minutes (unref'd so it never blocks shutdown)
void runMaintenanceSweep();
const cleanupInterval = setInterval(() => {
  void runMaintenanceSweep();
}, 15 * 60 * 1000);
if (typeof cleanupInterval.unref === 'function') {
  cleanupInterval.unref();
}

async function fileExists(filePath) {
  try {
    await fs.promises.access(filePath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Strictly locate a job's source video file using exact jobId match only (never prefix match)
 */
async function findVideoFileForJob(jobId) {
  if (!isValidJobId(jobId)) {
    return null;
  }

  const job = jobs.get(jobId);
  if (job && job.filePath) {
    const safeJobPath = safeResolveInDir(UPLOADS_DIR, path.basename(job.filePath));
    if (safeJobPath && safeJobPath === path.resolve(job.filePath) && await fileExists(safeJobPath)) {
      return safeJobPath;
    }
  }

  try {
    const files = await fs.promises.readdir(UPLOADS_DIR);
    const match = files.find(f => {
      const ext = path.extname(f).toLowerCase();
      return VIDEO_EXTENSIONS.has(ext) && path.parse(f).name === jobId;
    });
    if (match) {
      return safeResolveInDir(UPLOADS_DIR, match);
    }
  } catch (err) {
    console.warn('[Lookup] Failed reading uploads directory:', err.message);
  }
  return null;
}

/**
 * Verify a request carries a valid signed access token for the target jobId
 */
function requireValidJobToken(req, res, jobId) {
  if (!isValidJobId(jobId)) {
    res.status(400).json({
      error: 'Unable to locate this video request. Please upload your video again.',
      errorCode: 'E_INVALID_JOB'
    });
    return false;
  }

  const token = extractTokenFromRequest(req);
  if (!verifyJobAccessToken(token, jobId)) {
    res.status(403).json({
      error: 'Your session for this video is invalid or has expired. Please upload it again.',
      errorCode: 'E_UNAUTHORIZED'
    });
    return false;
  }
  return true;
}

/**
 * Map internal processing errors to safe, user-friendly messages and opaque debug error codes
 */
function mapProcessingErrorToUserResponse(err, stage) {
  const category = err?.category || 'unknown';
  const rawMsg = String(err?.message || '');

  if (category === 'daily_quota_exhausted' || category === 'billing_quota_exhausted') {
    return {
      statusCode: 503,
      errorCode: 'E_UNAVAILABLE',
      userMessage: 'Video processing is temporarily unavailable. Please try again later.'
    };
  }

  if (category === 'rate_limit') {
    return {
      statusCode: 429,
      errorCode: 'E_TEMPORARY',
      userMessage: "We're experiencing a temporary issue. Please try again shortly."
    };
  }

  if (
    category === 'service_unavailable' ||
    category === 'server_error' ||
    category === 'timeout' ||
    category === 'network'
  ) {
    return {
      statusCode: 503,
      errorCode: 'E_TEMPORARY',
      userMessage: "We're experiencing a temporary issue. Please try again shortly."
    };
  }

  if (stage === 'extract') {
    return {
      statusCode: 500,
      errorCode: 'E_AUDIO_PREP',
      userMessage: 'Something went wrong while processing your video. Please try again later.'
    };
  }

  if (/did not detect any spoken dialogue/i.test(rawMsg)) {
    return {
      statusCode: 422,
      errorCode: 'E_NO_SPEECH',
      userMessage: 'No spoken dialogue was detected in this video.'
    };
  }

  return {
    statusCode: 500,
    errorCode: 'E_PROCESSING',
    userMessage: 'Something went wrong while processing your video. Please try again later.'
  };
}

/**
 * Strip server-internal fields before sending job metadata to the frontend
 */
function toPublicJobData(jobData) {
  const { filePath, ...publicFields } = jobData;
  return publicFields;
}

/**
 * Stream a validated file safely with HTTP 206 Partial Content support and error handling
 */
async function streamVideoFile(req, res, filePath, filename, options = {}) {
  let stat;
  try {
    stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) {
      return res.status(404).json({ error: 'Requested video file is not available.' });
    }
  } catch {
    return res.status(404).json({ error: 'Requested video file does not exist or has expired.' });
  }

  const fileSize = stat.size;
  const range = req.headers.range;
  let stream;
  let released = false;

  incrementStreamCount(filename);
  const releaseStream = () => {
    if (released) return;
    released = true;
    decrementStreamCount(filename);
  };

  if (options.asDownload) {
    res.setHeader('Content-Disposition', `attachment; filename="${options.downloadName || 'video_subtitled.mp4'}"`);
  }

  if (range && !options.asDownload) {
    const parsedRange = parseByteRangeHeader(range, fileSize);
    if (!parsedRange.valid) {
      releaseStream();
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      return res.status(416).json({ error: 'Requested byte range is not satisfiable.' });
    }

    const { start, end } = parsedRange;
    const chunkSize = (end - start) + 1;
    stream = fs.createReadStream(filePath, { start, end });
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': 'video/mp4',
      'X-Content-Type-Options': 'nosniff'
    });
  } else {
    stream = fs.createReadStream(filePath);
    res.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Content-Length': fileSize,
      'Content-Type': 'video/mp4',
      'X-Content-Type-Options': 'nosniff'
    });
  }

  stream.on('error', (err) => {
    console.error(`[Stream] Error streaming ${filename}:`, err.message);
    releaseStream();
    if (!res.headersSent) {
      res.status(500).json({ error: 'Unable to play video right now. Please try again.' });
    } else {
      res.destroy();
    }
  });

  stream.on('close', releaseStream);
  res.on('close', () => {
    if (!stream.destroyed) {
      stream.destroy();
    }
    releaseStream();
  });

  stream.pipe(res);
}

// ==================================================
// API ROUTES
// ==================================================

/**
 * Health & AI Service Connection Status (sanitized for public frontend)
 */
app.get('/api/status', async (req, res) => {
  try {
    const geminiStatus = await testGeminiConnection();
    if (!geminiStatus.connected) {
      console.warn('[Status Check] AI service check failed:', sanitizeErrorMessage(geminiStatus.error || 'Disconnected', process.env.GEMINI_API_KEY));
    }
    res.json({
      server: 'running',
      version: '1.0.0',
      maxUploadSizeMb: Math.round(MAX_UPLOAD_SIZE / (1024 * 1024)),
      gemini: {
        connected: Boolean(geminiStatus.connected)
      }
    });
  } catch (error) {
    console.error('[Status Check] Unexpected error:', sanitizeErrorMessage(error.message, process.env.GEMINI_API_KEY));
    res.status(500).json({
      server: 'running',
      gemini: { connected: false }
    });
  }
});

/**
 * Video Upload Endpoint (Max 200 MB, bounded simultaneous uploads)
 */
app.post('/api/upload', (req, res) => {
  if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
    return res.status(503).json({
      error: 'Server is busy handling other uploads. Please try again in a moment.',
      errorCode: 'E_UPLOAD_BUSY'
    });
  }

  activeUploads += 1;
  let uploadSlotReleased = false;
  const releaseUploadSlot = () => {
    if (uploadSlotReleased) return;
    uploadSlotReleased = true;
    activeUploads = Math.max(0, activeUploads - 1);
  };
  res.on('close', releaseUploadSlot);
  res.on('finish', releaseUploadSlot);

  upload.single('video')(req, res, async (err) => {
    if (err) {
      releaseUploadSlot();
      console.error('[Upload] Middleware error:', sanitizeErrorMessage(err.message, process.env.GEMINI_API_KEY));
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          error: 'Your video exceeds the 200 MB limit. Please choose a smaller file.',
          errorCode: 'UPLOAD_TOO_LARGE'
        });
      }
      if (err.isFormatError) {
        return res.status(400).json({
          error: err.message,
          errorCode: 'UNSUPPORTED_FORMAT'
        });
      }
      return res.status(400).json({
        error: 'Unable to upload your video. Please try again.',
        errorCode: 'UPLOAD_FAILED'
      });
    }

    if (!req.file) {
      releaseUploadSlot();
      return res.status(400).json({
        error: 'Please select a video file to upload.',
        errorCode: 'NO_FILE_PROVIDED'
      });
    }

    const uploadedPath = req.file.path;
    const filename = req.file.filename;
    const jobId = path.parse(filename).name;

    try {
      // Validate actual video format and audio stream with FFprobe
      const probeInfo = await probeVideo(uploadedPath);

      if (!probeInfo.hasAudio) {
        await safeUnlink(uploadedPath);
        return res.status(400).json({
          error: 'This video does not contain an audio track. Audio is required to generate subtitles.',
          errorCode: 'NO_AUDIO_TRACK'
        });
      }

      const accessToken = createJobAccessToken(jobId, FILE_RETENTION_MS);

      const jobData = {
        jobId,
        filename,
        originalName: req.file.originalname,
        filePath: uploadedPath,
        size: req.file.size,
        duration: probeInfo.duration,
        width: probeInfo.width,
        height: probeInfo.height,
        hasAudio: probeInfo.hasAudio,
        accessToken,
        videoUrl: `/api/video/${filename}?token=${encodeURIComponent(accessToken)}`,
        createdAt: Date.now()
      };

      jobs.set(jobId, jobData);

      res.status(200).json({
        success: true,
        ...toPublicJobData(jobData)
      });
    } catch (probeError) {
      console.error(`[Upload] Video probe error for ${filename}:`, probeError.message);
      await safeUnlink(uploadedPath);
      return res.status(400).json({
        error: 'Unable to upload your video. Please check that the file is valid and try again.',
        errorCode: 'INVALID_VIDEO_FILE'
      });
    } finally {
      releaseUploadSlot();
    }
  });
});

/**
 * Load Sample Video for quick testing (async copy + signed access token)
 */
app.post('/api/sample-video', async (req, res) => {
  try {
    const { sampleName = 'dialogue' } = req.body || {};
    const sampleFilename = sampleName === 'presentation' ? 'sample_presentation.mp4' : 'sample_dialogue.mp4';

    const possiblePaths = [
      path.join(__dirname, '../client/public/samples', sampleFilename),
      path.join(__dirname, '../../Subtitle Generator', sampleFilename)
    ];

    let foundPath = null;
    for (const candidatePath of possiblePaths) {
      if (await fileExists(candidatePath)) {
        foundPath = candidatePath;
        break;
      }
    }

    if (!foundPath) {
      console.error('[Sample Video] Sample file not found:', sampleFilename);
      return res.status(404).json({
        error: 'Sample video is currently unavailable. Please try uploading your own video.',
        errorCode: 'SAMPLE_NOT_FOUND'
      });
    }

    const uniqueId = generateJobId('sample');
    const destFilename = `${uniqueId}.mp4`;
    const destPath = safeResolveInDir(UPLOADS_DIR, destFilename);
    if (!destPath) {
      throw new Error('Failed to resolve sample destination path');
    }

    await fs.promises.copyFile(foundPath, destPath);

    const probeInfo = await probeVideo(destPath);
    const stats = await fs.promises.stat(destPath);
    const accessToken = createJobAccessToken(uniqueId, FILE_RETENTION_MS);

    const jobData = {
      jobId: uniqueId,
      filename: destFilename,
      originalName: sampleFilename,
      filePath: destPath,
      size: stats.size,
      duration: probeInfo.duration,
      width: probeInfo.width,
      height: probeInfo.height,
      hasAudio: probeInfo.hasAudio,
      accessToken,
      videoUrl: `/api/video/${destFilename}?token=${encodeURIComponent(accessToken)}`,
      createdAt: Date.now()
    };

    jobs.set(uniqueId, jobData);

    res.json({
      success: true,
      ...toPublicJobData(jobData)
    });
  } catch (err) {
    console.error('[Sample Video] Error loading sample:', err.message);
    res.status(500).json({
      error: 'Unable to load the sample video. Please try again.',
      errorCode: 'SAMPLE_LOAD_FAILED'
    });
  }
});

/**
 * Stream Video with HTTP 206 Partial Content (token-verified, Range-validated)
 */
app.get('/api/video/:filename', async (req, res) => {
  const parsed = parseVideoFilename(req.params.filename);
  if (!parsed) {
    return res.status(400).json({ error: 'Invalid video request.' });
  }

  if (!requireValidJobToken(req, res, parsed.jobId)) {
    return;
  }

  const targetDir = parsed.kind === 'rendered' ? OUTPUTS_DIR : UPLOADS_DIR;
  const filePath = safeResolveInDir(targetDir, parsed.filename);
  if (!filePath) {
    return res.status(400).json({ error: 'Invalid video request.' });
  }

  await streamVideoFile(req, res, filePath, parsed.filename, { asDownload: false });
});

/**
 * Get live processing stage for a job (token-verified)
 */
app.get('/api/process/status/:jobId', (req, res) => {
  const { jobId } = req.params;
  if (!requireValidJobToken(req, res, jobId)) {
    return;
  }

  const status = jobProcessingStatus.get(jobId) || {
    stage: 'idle',
    failedStage: null,
    error: null
  };
  res.json({
    jobId,
    inFlight: activeProcessingJobs.has(jobId),
    rendering: activeRenderJobs.has(jobId),
    ...status
  });
});

/**
 * Process Video: Audio Extraction + Gemini Transcription + Translation
 */
app.post('/api/process', async (req, res) => {
  const {
    jobId,
    spokenLanguage = 'auto',
    subtitleLanguage = 'auto',
    mode = 'cleaned' // 'cleaned' or 'verbatim'
  } = req.body || {};

  if (!jobId) {
    return res.status(400).json({
      error: 'Please upload a video before starting processing.',
      errorCode: 'MISSING_JOB_ID'
    });
  }

  if (!requireValidJobToken(req, res, jobId)) {
    return;
  }

  if (activeProcessingJobs.has(jobId) || activeRenderJobs.has(jobId)) {
    return res.status(409).json({
      error: 'Your video is already being processed. Please wait a moment.',
      errorCode: 'JOB_IN_PROGRESS'
    });
  }

  const job = jobs.get(jobId);
  const videoPath = await findVideoFileForJob(jobId);

  if (!videoPath) {
    console.warn(`[Job ${jobId}] Video file not found on server for processing.`);
    return res.status(404).json({
      error: 'Your uploaded video could not be found or has expired. Please upload it again.',
      errorCode: 'VIDEO_NOT_FOUND'
    });
  }

  const audioPath = safeResolveInDir(UPLOADS_DIR, `${jobId}.mp3`);
  if (!audioPath) {
    return res.status(400).json({ error: 'Unable to process this video request.', errorCode: 'E_INVALID_JOB' });
  }

  let currentStage = 'extract';
  activeProcessingJobs.add(jobId);
  jobProcessingStatus.set(jobId, { stage: 'extract', failedStage: null, error: null, updatedAt: Date.now() });

  try {
    // 1. Audio Extraction (atomic inside ffmpegService)
    console.log(`[Job ${jobId}] Extracting audio with FFmpeg...`);
    await extractAudio(videoPath, audioPath);

    // 2. Gemini Speech-to-Text
    currentStage = 'transcribe';
    jobProcessingStatus.set(jobId, { stage: 'transcribe', failedStage: null, error: null, updatedAt: Date.now() });
    console.log(`[Job ${jobId}] Running Gemini Speech-to-Text (mode: ${mode}, language: ${spokenLanguage})...`);
    const duration = job ? job.duration : 0;
    const transcribeResult = await transcribeAudio(audioPath, {
      spokenLanguage,
      mode,
      videoDuration: duration
    });

    const detectedLanguage = transcribeResult.detectedLanguage || 'English';
    let segments = transcribeResult.segments;
    const originalSegments = JSON.parse(JSON.stringify(segments));

    // 3. Translation (if target is selected and differs from source)
    const needsTranslation = Boolean(
      subtitleLanguage &&
      subtitleLanguage.toLowerCase() !== 'auto' &&
      subtitleLanguage.toLowerCase() !== 'original' &&
      subtitleLanguage.toLowerCase() !== detectedLanguage.toLowerCase()
    );

    if (needsTranslation) {
      currentStage = 'translate';
      jobProcessingStatus.set(jobId, { stage: 'translate', failedStage: null, error: null, updatedAt: Date.now() });
      console.log(`[Job ${jobId}] Translating subtitles from ${detectedLanguage} to ${subtitleLanguage}...`);
      segments = await translateSegments(segments, detectedLanguage, subtitleLanguage);
    }

    if (job) {
      job.segments = segments;
      job.originalSegments = originalSegments;
      job.detectedLanguage = detectedLanguage;
      job.spokenLanguage = spokenLanguage;
      job.subtitleLanguage = subtitleLanguage;
    }

    jobProcessingStatus.set(jobId, { stage: 'completed', failedStage: null, error: null, updatedAt: Date.now() });

    res.json({
      success: true,
      jobId,
      detectedLanguage,
      spokenLanguage,
      subtitleLanguage,
      translated: needsTranslation,
      segments,
      originalSegments
    });
  } catch (err) {
    const detailedLog = sanitizeErrorMessage(
      err.detailedMessage || err.message || 'Unknown processing failure',
      process.env.GEMINI_API_KEY
    );
    const { statusCode, errorCode, userMessage } = mapProcessingErrorToUserResponse(err, currentStage);

    jobProcessingStatus.set(jobId, {
      stage: 'error',
      failedStage: currentStage,
      errorCode,
      error: userMessage,
      updatedAt: Date.now()
    });

    console.error(`[Job ${jobId}] Processing failed at stage "${currentStage}" [errorCode=${errorCode}, category=${err.category || 'unknown'}]:`, detailedLog);
    if (err.stack) {
      console.error(sanitizeErrorMessage(err.stack, process.env.GEMINI_API_KEY));
    }

    res.status(statusCode).json({
      error: userMessage,
      errorCode,
      failedStage: currentStage
    });
  } finally {
    activeProcessingJobs.delete(jobId);
  }
});

/**
 * Burn Subtitles and Render Final Video (token-verified + render lock + cross-stage lock)
 */
app.post('/api/render', async (req, res) => {
  const {
    jobId,
    segments,
    style = {}
  } = req.body || {};

  if (!jobId || !segments || !Array.isArray(segments) || segments.length === 0) {
    return res.status(400).json({
      error: 'Please generate or add subtitles before downloading your video.',
      errorCode: 'INVALID_RENDER_REQUEST'
    });
  }

  if (!requireValidJobToken(req, res, jobId)) {
    return;
  }

  if (activeRenderJobs.has(jobId) || activeProcessingJobs.has(jobId)) {
    return res.status(409).json({
      error: 'Your video is already being prepared. Please wait a moment.',
      errorCode: 'RENDER_IN_PROGRESS'
    });
  }

  const videoPath = await findVideoFileForJob(jobId);

  if (!videoPath) {
    console.warn(`[Job ${jobId}] Original video not found for rendering.`);
    return res.status(404).json({
      error: 'Your uploaded video could not be found or has expired. Please upload it again.',
      errorCode: 'VIDEO_NOT_FOUND',
      failedStage: 'render'
    });
  }

  const assPath = safeResolveInDir(UPLOADS_DIR, `${jobId}.ass`);
  const outputFilename = `${jobId}_subtitled.mp4`;
  const outputPath = safeResolveInDir(OUTPUTS_DIR, outputFilename);
  if (!assPath || !outputPath) {
    return res.status(400).json({ error: 'Unable to prepare this video.', errorCode: 'E_INVALID_JOB' });
  }

  const tempAssPath = `${assPath}.tmp_${process.pid}_${Date.now()}.ass`;
  activeRenderJobs.add(jobId);

  try {
    const probe = await probeVideo(videoPath);
    const videoWidth = probe.width || 1280;
    const videoHeight = probe.height || 720;

    // Validate segments
    const validSegments = validateAndAlignSegments(segments, probe.duration);

    // Write ASS subtitle file atomically
    const assContent = toASS(validSegments, {
      ...style,
      videoWidth,
      videoHeight
    });
    await fs.promises.writeFile(tempAssPath, assContent, 'utf8');
    await fs.promises.rename(tempAssPath, assPath);

    console.log(`[Job ${jobId}] Burning subtitles with FFmpeg into ${outputFilename}...`);
    await burnSubtitles(videoPath, assPath, outputPath);

    const token = extractTokenFromRequest(req);
    const encodedToken = encodeURIComponent(token);

    res.json({
      success: true,
      jobId,
      outputFilename,
      downloadUrl: `/api/download/video/${outputFilename}?token=${encodedToken}`,
      videoUrl: `/api/video/${outputFilename}?token=${encodedToken}`
    });
  } catch (err) {
    await safeUnlink(tempAssPath);
    console.error(`[Job ${jobId}] Render error:`, sanitizeErrorMessage(err.message, process.env.GEMINI_API_KEY));
    res.status(500).json({
      error: "We couldn't complete your video. Please try again later.",
      errorCode: 'E_RENDER',
      failedStage: 'render'
    });
  } finally {
    activeRenderJobs.delete(jobId);
  }
});

/**
 * Download Rendered MP4 Video (token-verified, sanitized filename, safe streaming)
 */
app.get('/api/download/video/:filename', async (req, res) => {
  const parsed = parseVideoFilename(req.params.filename);
  if (!parsed || parsed.kind !== 'rendered') {
    return res.status(400).json({ error: 'Invalid download request.' });
  }

  if (!requireValidJobToken(req, res, parsed.jobId)) {
    return;
  }

  const filePath = safeResolveInDir(OUTPUTS_DIR, parsed.filename);
  if (!filePath) {
    return res.status(400).json({ error: 'Invalid download request.' });
  }

  const job = jobs.get(parsed.jobId);
  const downloadName = job && job.originalName
    ? sanitizeDownloadFilename(job.originalName, 'video', '_subtitled.mp4')
    : 'video_subtitled.mp4';

  await streamVideoFile(req, res, filePath, parsed.filename, {
    asDownload: true,
    downloadName
  });
});

/**
 * Download Subtitle Files (SRT, VTT, TXT)
 */
app.post('/api/download/subtitles', (req, res) => {
  const { segments = [], format = 'srt', filename = 'subtitles' } = req.body || {};

  if (!Array.isArray(segments) || segments.length === 0) {
    return res.status(400).json({ error: 'No subtitle segments provided.' });
  }

  let content = '';
  let contentType = 'text/plain; charset=utf-8';
  let ext = 'srt';

  switch (String(format).toLowerCase()) {
    case 'vtt':
      content = toVTT(segments);
      contentType = 'text/vtt; charset=utf-8';
      ext = 'vtt';
      break;
    case 'txt':
      content = toTXT(segments);
      contentType = 'text/plain; charset=utf-8';
      ext = 'txt';
      break;
    case 'srt':
    default:
      content = toSRT(segments);
      contentType = 'application/x-subrip; charset=utf-8';
      ext = 'srt';
      break;
  }

  const cleanBaseName = String(filename || 'subtitles').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const downloadFileName = `${cleanBaseName || 'subtitles'}.${ext}`;

  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${downloadFileName}"`);
  res.send(content);
});

// Global error handler to ensure Express never sends stack traces to clients
app.use((err, req, res, next) => {
  console.error('[Server] Unhandled request error:', sanitizeErrorMessage(err?.message || 'Unknown error', process.env.GEMINI_API_KEY));
  if (err?.stack) {
    console.error(sanitizeErrorMessage(err.stack, process.env.GEMINI_API_KEY));
  }
  if (res.headersSent) {
    return next(err);
  }
  res.status(500).json({
    error: 'Something went wrong. Please try again later.',
    errorCode: 'SERVER_ERROR'
  });
});

// Start server
const server = app.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(` AI Subtitle Generator Server running on port ${PORT}`);
  console.log(` Model: ${process.env.GEMINI_MODEL || 'gemini-3.8-flash'}`);
  console.log(` Max Upload: ${(MAX_UPLOAD_SIZE / (1024 * 1024)).toFixed(0)} MB`);
  console.log(`==================================================`);
});

// Graceful shutdown handling
let isShuttingDown = false;
function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[Server] Received ${signal}. Shutting down gracefully...`);
  clearInterval(cleanupInterval);

  const forceExitTimer = setTimeout(() => {
    console.warn('[Server] Force-terminating active child processes and exiting.');
    terminateActiveProcesses();
    process.exit(1);
  }, 10000);
  if (typeof forceExitTimer.unref === 'function') {
    forceExitTimer.unref();
  }

  server.close(() => {
    terminateActiveProcesses();
    clearTimeout(forceExitTimer);
    console.log('[Server] Shutdown complete.');
    process.exit(0);
  });
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled promise rejection:', sanitizeErrorMessage(reason?.message || String(reason), process.env.GEMINI_API_KEY));
});

process.on('uncaughtException', (err) => {
  console.error('[Server] Uncaught exception:', sanitizeErrorMessage(err?.message || String(err), process.env.GEMINI_API_KEY));
  if (err?.stack) {
    console.error(sanitizeErrorMessage(err.stack, process.env.GEMINI_API_KEY));
  }
  gracefulShutdown('uncaughtException');
});
