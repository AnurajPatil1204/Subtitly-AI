const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { createSemaphore } = require('./security');

const DEFAULT_FFPROBE_TIMEOUT_MS = parseInt(process.env.FFPROBE_TIMEOUT_MS, 10) || 30000;
const DEFAULT_EXTRACT_TIMEOUT_MS = parseInt(process.env.FFMPEG_EXTRACT_TIMEOUT_MS, 10) || 180000;
const DEFAULT_RENDER_TIMEOUT_MS = parseInt(process.env.FFMPEG_RENDER_TIMEOUT_MS, 10) || 600000;
const DEFAULT_MAX_BUFFER_BYTES = parseInt(process.env.FFMPEG_MAX_BUFFER_BYTES, 10) || 10 * 1024 * 1024; // 10 MB

const CPU_COUNT = os.cpus()?.length || 4;
const DEFAULT_RENDER_THREADS = Math.max(1, Math.min(4, parseInt(process.env.FFMPEG_THREADS, 10) || Math.floor(CPU_COUNT / 2) || 2));
const DEFAULT_EXTRACT_THREADS = Math.max(1, Math.min(2, DEFAULT_RENDER_THREADS));

const probeSemaphore = createSemaphore(parseInt(process.env.MAX_CONCURRENT_PROBES, 10) || 4);
const extractSemaphore = createSemaphore(parseInt(process.env.MAX_CONCURRENT_EXTRACTS, 10) || 2);
const renderSemaphore = createSemaphore(parseInt(process.env.MAX_CONCURRENT_RENDERS, 10) || 1);

// Track active child processes for graceful shutdown
const activeChildProcesses = new Set();

function execFileAsync(bin, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      bin,
      args,
      {
        shell: false,
        windowsHide: true,
        maxBuffer: options.maxBuffer || DEFAULT_MAX_BUFFER_BYTES,
        timeout: options.timeout || DEFAULT_RENDER_TIMEOUT_MS
      },
      (error, stdout, stderr) => {
        activeChildProcesses.delete(child);
        if (error) {
          error.stderr = stderr;
          return reject(error);
        }
        resolve({ stdout, stderr });
      }
    );
    activeChildProcesses.add(child);
  });
}

function terminateActiveProcesses() {
  for (const child of activeChildProcesses) {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore already exited child
    }
  }
  activeChildProcesses.clear();
}

async function safeUnlink(filePath) {
  try {
    await fs.promises.unlink(filePath);
  } catch (e) {
    if (e && e.code !== 'ENOENT') {
      console.warn(`[Cleanup] Failed to remove temp file ${filePath}:`, e.message);
    }
  }
}

function escapeFFmpegFilterPath(filePath) {
  return path.resolve(filePath)
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/,/g, '\\,')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

/**
 * Probe video file for metadata: duration, streams, resolution, audio presence
 */
async function probeVideo(videoPath) {
  return probeSemaphore.run(async () => {
    try {
      const args = [
        '-v', 'error',
        '-print_format', 'json',
        '-show_format',
        '-show_streams',
        videoPath
      ];
      const { stdout } = await execFileAsync('ffprobe', args, {
        timeout: DEFAULT_FFPROBE_TIMEOUT_MS,
        maxBuffer: DEFAULT_MAX_BUFFER_BYTES
      });
      const data = JSON.parse(stdout);

      const videoStream = data.streams?.find(s => s.codec_type === 'video');
      const audioStream = data.streams?.find(s => s.codec_type === 'audio');

      const duration = parseFloat(data.format?.duration || videoStream?.duration || 0);
      const size = parseInt(data.format?.size || 0, 10);
      const width = videoStream ? parseInt(videoStream.width, 10) : 1280;
      const height = videoStream ? parseInt(videoStream.height, 10) : 720;
      const hasAudio = !!audioStream;

      return {
        duration,
        size,
        width,
        height,
        hasAudio,
        videoCodec: videoStream?.codec_name || 'unknown',
        audioCodec: audioStream?.codec_name || 'none'
      };
    } catch (error) {
      console.error('Error probing video:', error.message);
      throw new Error(`Failed to probe video file: ${error.message}`);
    }
  });
}

/**
 * Extract audio from video file to 16kHz mono MP3 atomically
 */
async function extractAudio(videoPath, audioOutputPath) {
  return extractSemaphore.run(async () => {
    const tempOutputPath = `${audioOutputPath}.tmp_${process.pid}_${Date.now()}.mp3`;
    try {
      // 16kHz mono MP3 is optimal for Gemini speech recognition (compact, high clarity)
      const args = [
        '-y',
        '-nostats',
        '-loglevel', 'error',
        '-i', videoPath,
        '-vn',
        '-acodec', 'libmp3lame',
        '-ar', '16000',
        '-ac', '1',
        '-threads', String(DEFAULT_EXTRACT_THREADS),
        tempOutputPath
      ];
      await execFileAsync('ffmpeg', args, {
        timeout: DEFAULT_EXTRACT_TIMEOUT_MS,
        maxBuffer: DEFAULT_MAX_BUFFER_BYTES
      });

      const stats = await fs.promises.stat(tempOutputPath);
      if (stats.size <= 0) {
        throw new Error('Audio extraction failed: output file is empty');
      }

      await fs.promises.rename(tempOutputPath, audioOutputPath);

      return {
        audioPath: audioOutputPath,
        size: stats.size
      };
    } catch (error) {
      await safeUnlink(tempOutputPath);
      console.error('Error extracting audio:', error.message);
      throw new Error(`FFmpeg audio extraction error: ${error.message}`);
    }
  });
}

/**
 * Burn ASS subtitles permanently into video frames atomically and verify output
 */
async function burnSubtitles(videoPath, assSubtitlePath, outputPath) {
  return renderSemaphore.run(async () => {
    const tempOutputPath = `${outputPath}.tmp_${process.pid}_${Date.now()}.mp4`;
    try {
      await fs.promises.access(videoPath, fs.constants.R_OK);
      await fs.promises.access(assSubtitlePath, fs.constants.R_OK);

      // Escape ASS filter path safely for Windows & POSIX libass parsing
      const safeAssPath = escapeFFmpegFilterPath(assSubtitlePath);

      // Encode with libx264 (fast preset, crf 21), bounded thread usage, copying audio track
      const args = [
        '-y',
        '-nostats',
        '-loglevel', 'error',
        '-i', videoPath,
        '-vf', `ass='${safeAssPath}'`,
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '21',
        '-threads', String(DEFAULT_RENDER_THREADS),
        '-c:a', 'copy',
        tempOutputPath
      ];

      console.log(`[FFmpeg] Starting subtitle burn-in (threads=${DEFAULT_RENDER_THREADS}, timeout=${DEFAULT_RENDER_TIMEOUT_MS}ms)...`);
      await execFileAsync('ffmpeg', args, {
        timeout: DEFAULT_RENDER_TIMEOUT_MS,
        maxBuffer: DEFAULT_MAX_BUFFER_BYTES
      });

      const stats = await fs.promises.stat(tempOutputPath);
      if (stats.size < 1000) {
        throw new Error(`Rendered video file is abnormally small (${stats.size} bytes), rendering failed`);
      }

      // Verify rendered output video using ffprobe before moving into place
      console.log('[FFmpeg] Verifying rendered video integrity...');
      const probe = await probeVideo(tempOutputPath);
      if (!probe.duration || probe.duration <= 0) {
        throw new Error('Rendered output has invalid duration or is corrupted');
      }

      await fs.promises.rename(tempOutputPath, outputPath);
      console.log(`[FFmpeg] Render successfully verified! Size: ${stats.size} bytes, Duration: ${probe.duration}s, Audio: ${probe.hasAudio}`);

      return {
        outputPath,
        size: stats.size,
        duration: probe.duration,
        width: probe.width,
        height: probe.height,
        hasAudio: probe.hasAudio,
        verified: true
      };
    } catch (error) {
      await safeUnlink(tempOutputPath);
      console.error('[FFmpeg] Subtitle burn error:', error.message);
      throw new Error(`FFmpeg burn-in rendering error: ${error.message}`);
    }
  });
}

/**
 * Periodically clean up old files in uploads and outputs asynchronously, skipping active files
 */
async function cleanupOldFiles(directories = [], maxAgeMs = 2 * 60 * 60 * 1000, isFileInUse = null) {
  const now = Date.now();
  for (const dir of directories) {
    let files;
    try {
      files = await fs.promises.readdir(dir);
    } catch (e) {
      if (e && e.code !== 'ENOENT') {
        console.warn(`Error reading directory for cleanup ${dir}:`, e.message);
      }
      continue;
    }

    for (const file of files) {
      if (typeof isFileInUse === 'function' && isFileInUse(file)) {
        continue;
      }
      const filePath = path.join(dir, file);
      try {
        const stats = await fs.promises.stat(filePath);
        if (stats.isFile() && now - stats.mtimeMs > maxAgeMs) {
          await fs.promises.unlink(filePath);
          console.log(`Cleaned up old file: ${file}`);
        }
      } catch {
        // ignore busy or already-removed files
      }
    }
  }
}

module.exports = {
  probeVideo,
  extractAudio,
  burnSubtitles,
  cleanupOldFiles,
  terminateActiveProcesses,
  escapeFFmpegFilterPath,
  safeUnlink,
  getConcurrencyStats: () => ({
    probe: probeSemaphore.getStats(),
    extract: extractSemaphore.getStats(),
    render: renderSemaphore.getStats()
  })
};
