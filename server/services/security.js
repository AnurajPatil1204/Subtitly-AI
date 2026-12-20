const crypto = require('crypto');
const path = require('path');

const JOB_ID_REGEX = /^(?:video|sample)_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCE_FILENAME_REGEX = /^((?:video|sample)_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(?:mp4|mov|webm|mkv)$/i;
const RENDERED_FILENAME_REGEX = /^((?:video|sample)_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_subtitled\.mp4$/i;

const DEFAULT_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours (matches media retention TTL)

// Use configured secret when available, otherwise generate a cryptographically strong ephemeral secret
const TOKEN_SECRET = process.env.JOB_TOKEN_SECRET && process.env.JOB_TOKEN_SECRET.trim().length >= 16
  ? process.env.JOB_TOKEN_SECRET.trim()
  : crypto.randomBytes(32).toString('hex');

if (!process.env.JOB_TOKEN_SECRET || process.env.JOB_TOKEN_SECRET.trim().length < 16) {
  console.warn('[Security] JOB_TOKEN_SECRET not set (or < 16 chars). Using ephemeral per-process secret; set JOB_TOKEN_SECRET in server/.env to keep job tokens valid across restarts.');
}

/**
 * Generate a cryptographically unique job ID
 */
function generateJobId(prefix = 'video') {
  const safePrefix = prefix === 'sample' ? 'sample' : 'video';
  return `${safePrefix}_${crypto.randomUUID()}`;
}

/**
 * Strictly validate a job ID format
 */
function isValidJobId(jobId) {
  return typeof jobId === 'string' && JOB_ID_REGEX.test(jobId);
}

/**
 * Extract and validate job ID from a source or rendered video filename
 */
function parseVideoFilename(filename) {
  if (typeof filename !== 'string') return null;
  const base = path.basename(filename);
  if (base !== filename) return null; // reject any path separator

  const srcMatch = base.match(SOURCE_FILENAME_REGEX);
  if (srcMatch) {
    return { filename: base, jobId: srcMatch[1], kind: 'source' };
  }
  const renMatch = base.match(RENDERED_FILENAME_REGEX);
  if (renMatch) {
    return { filename: base, jobId: renMatch[1], kind: 'rendered' };
  }
  return null;
}

/**
 * Safely resolve a filename strictly inside a target base directory
 */
function safeResolveInDir(baseDir, filename) {
  if (typeof filename !== 'string' || !filename || filename !== path.basename(filename)) {
    return null;
  }
  if (filename.includes('\0') || filename.includes('..')) {
    return null;
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, filename);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

/**
 * Sign an HMAC-SHA256 access token bound strictly to a specific jobId
 */
function createJobAccessToken(jobId, ttlMs = DEFAULT_TOKEN_TTL_MS) {
  if (!isValidJobId(jobId)) {
    throw new Error('Cannot issue token for invalid jobId');
  }
  const payloadObj = {
    j: jobId,
    e: Date.now() + ttlMs
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

/**
 * Verify an HMAC-SHA256 access token against an expected jobId using timing-safe comparison
 */
function verifyJobAccessToken(token, expectedJobId) {
  if (typeof token !== 'string' || !isValidJobId(expectedJobId)) {
    return false;
  }
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return false;

  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload || payload.j !== expectedJobId) return false;
    if (typeof payload.e !== 'number' || Date.now() > payload.e) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Extract job access token from headers, query string, or request body
 */
function extractTokenFromRequest(req) {
  const headerToken = req.headers['x-job-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  if (typeof req.query?.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  if (typeof req.body?.accessToken === 'string' && req.body.accessToken.trim()) {
    return req.body.accessToken.trim();
  }
  return '';
}

/**
 * Lightweight FIFO async semaphore for bounding concurrency
 */
function createSemaphore(maxConcurrent = 1) {
  const limit = Math.max(1, parseInt(maxConcurrent, 10) || 1);
  let active = 0;
  const queue = [];

  async function acquire() {
    if (active < limit) {
      active += 1;
      return;
    }
    await new Promise(resolve => queue.push(resolve));
    active += 1;
  }

  function release() {
    active = Math.max(0, active - 1);
    if (queue.length > 0 && active < limit) {
      const next = queue.shift();
      next();
    }
  }

  async function run(fn) {
    await acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  }

  return {
    run,
    getStats: () => ({ limit, active, queued: queue.length })
  };
}

/**
 * Parse and validate single HTTP byte-range header
 */
function parseByteRangeHeader(rangeHeader, fileSize) {
  if (!rangeHeader || typeof rangeHeader !== 'string') {
    return { valid: false, reason: 'missing' };
  }
  const trimmed = rangeHeader.trim();
  const match = trimmed.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) {
    return { valid: false, reason: 'malformed' };
  }
  const [, startStr, endStr] = match;
  if (startStr === '' && endStr === '') {
    return { valid: false, reason: 'empty' };
  }

  let start;
  let end;

  if (startStr === '') {
    // Suffix byte-range-spec: bytes=-N
    const suffixLength = Number(endStr);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return { valid: false, reason: 'invalid_suffix' };
    }
    start = Math.max(0, fileSize - suffixLength);
    end = fileSize - 1;
  } else {
    start = Number(startStr);
    end = endStr === '' ? fileSize - 1 : Number(endStr);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      return { valid: false, reason: 'not_integer' };
    }
    if (start < 0 || start >= fileSize || end < start) {
      return { valid: false, reason: 'out_of_range' };
    }
    end = Math.min(end, fileSize - 1);
  }

  return { valid: true, start, end };
}

/**
 * Sanitize a download filename for Content-Disposition
 */
function sanitizeDownloadFilename(rawName, fallbackBase = 'video', suffix = '_subtitled.mp4') {
  const parsedBase = path.parse(String(rawName || '')).name;
  const cleaned = parsedBase.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '').slice(0, 80);
  return `${cleaned || fallbackBase}${suffix}`;
}

module.exports = {
  JOB_ID_REGEX,
  generateJobId,
  isValidJobId,
  parseVideoFilename,
  safeResolveInDir,
  createJobAccessToken,
  verifyJobAccessToken,
  extractTokenFromRequest,
  createSemaphore,
  parseByteRangeHeader,
  sanitizeDownloadFilename,
  DEFAULT_TOKEN_TTL_MS
};
