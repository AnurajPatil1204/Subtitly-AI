const fs = require('fs');
const path = require('path');
const { createSemaphore } = require('./security');

// Ensure dotenv is loaded with explicit paths
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_GEMINI_TIMEOUT_MS = 120000;
const MAX_GEMINI_TIMEOUT_MS = 300000;
const STATUS_CHECK_TIMEOUT_MS = 15000;

// Limit simultaneous Gemini API calls to protect shared quota and prevent burst 429s
const geminiSemaphore = createSemaphore(parseInt(process.env.MAX_CONCURRENT_GEMINI_REQUESTS, 10) || 2);

// Models verified to support generationConfig.thinkingConfig.thinkingBudget = 0
const MODELS_SUPPORTING_ZERO_THINKING_BUDGET = new Set([
  'gemini-flash-latest',
  'gemini-3.8-flash',
  'gemini-3.5-flash'
]);

// In-memory daily quota cooldown tracker keyed by model ID and quotaDimensions.model
const exhaustedModelQuotas = new Map();
const DEFAULT_UNKNOWN_DAILY_COOLDOWN_MS = 10 * 60 * 1000;

function clearQuotaCache() {
  exhaustedModelQuotas.clear();
}

function getQuotaStatus() {
  const now = Date.now();
  const active = {};
  for (const [modelName, entry] of exhaustedModelQuotas.entries()) {
    if (entry.resetAtMs > now) {
      active[modelName] = { ...entry, remainingSeconds: Math.ceil((entry.resetAtMs - now) / 1000) };
    } else {
      exhaustedModelQuotas.delete(modelName);
    }
  }
  return active;
}

/**
 * Get API Key, Model, and Timeout configuration from environment
 */
function getConfig() {
  const apiKey = process.env.GEMINI_API_KEY || '';
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const parsedTimeout = parseInt(process.env.GEMINI_TIMEOUT_MS, 10);
  const timeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0
    ? parsedTimeout
    : DEFAULT_GEMINI_TIMEOUT_MS;
  return { apiKey, model, timeoutMs };
}

/**
 * Compute a sensible duration-aware timeout (at least configured base timeout)
 */
function computeGeminiTimeoutMs(videoDurationSeconds = 0, baseTimeoutMs = getConfig().timeoutMs) {
  const duration = Number(videoDurationSeconds);
  if (!Number.isFinite(duration) || duration <= 0) {
    return baseTimeoutMs;
  }
  // Add 250ms per second of audio/video for long recordings, capped at 5 minutes
  const scaled = baseTimeoutMs + Math.ceil(duration * 250);
  return Math.min(MAX_GEMINI_TIMEOUT_MS, Math.max(baseTimeoutMs, scaled));
}

/**
 * Redact API keys or sensitive query tokens from error messages
 */
function sanitizeErrorMessage(message, apiKey = '') {
  let sanitized = String(message || 'Unknown error');
  if (apiKey) {
    sanitized = sanitized.split(apiKey).join('[REDACTED]');
  }
  if (process.env.JOB_TOKEN_SECRET) {
    sanitized = sanitized.split(process.env.JOB_TOKEN_SECRET).join('[REDACTED]');
  }
  sanitized = sanitized.replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
  sanitized = sanitized.replace(/([?&]token=)[^&\s"']+/gi, '$1[REDACTED]');
  sanitized = sanitized.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]');
  return sanitized;
}

/**
 * Mask API key for secure status reporting
 */
function maskApiKey(key) {
  if (!key) return 'Not configured';
  if (key.length <= 8) return '****';
  return `${key.substring(0, 6)}...${key.substring(key.length - 4)}`;
}

/**
 * Safely parse JSON response text from Gemini API
 */
async function parseJsonResponseSafe(response) {
  const rawText = await response.text();
  if (!rawText) {
    return { data: null, rawText: '' };
  }
  try {
    return { data: JSON.parse(rawText), rawText };
  } catch (err) {
    return { data: null, rawText };
  }
}

/**
 * Verify Gemini API key and model connectivity
 */
async function testGeminiConnection() {
  const { apiKey, model } = getConfig();
  if (!apiKey) {
    return {
      connected: false,
      model,
      maskedKey: 'Not configured',
      error: 'GEMINI_API_KEY environment variable is missing in server .env'
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), STATUS_CHECK_TIMEOUT_MS);

  try {
    const url = `${GEMINI_API_BASE}/models/${model}?key=${apiKey}`;
    const res = await fetch(url, { signal: controller.signal });
    const { data, rawText } = await parseJsonResponseSafe(res);

    if (!res.ok || data?.error) {
      const msg = data?.error?.message || rawText?.slice(0, 200) || `HTTP ${res.status}`;
      return {
        connected: false,
        model,
        maskedKey: maskApiKey(apiKey),
        error: sanitizeErrorMessage(msg, apiKey)
      };
    }

    return {
      connected: true,
      model,
      displayName: data?.displayName || model,
      maskedKey: maskApiKey(apiKey)
    };
  } catch (err) {
    const msg = err.name === 'AbortError'
      ? `Connection check timed out after ${STATUS_CHECK_TIMEOUT_MS} ms`
      : err.message;
    return {
      connected: false,
      model,
      maskedKey: maskApiKey(apiKey),
      error: `Network/connection error: ${sanitizeErrorMessage(msg, apiKey)}`
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Upload audio file using Google AI File API for large files (> 15MB)
 */
async function uploadToGeminiFileAPI(audioPath, apiKey, timeoutMs = getConfig().timeoutMs) {
  const stats = await fs.promises.stat(audioPath);
  const mimeType = 'audio/mp3';

  // 1. Initiate resumable upload
  const initController = new AbortController();
  const initTimeoutId = setTimeout(() => initController.abort(), timeoutMs);
  let uploadUrl;
  try {
    const initRes = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${apiKey}`, {
      method: 'POST',
      headers: {
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': stats.size.toString(),
        'X-Goog-Upload-Header-Content-Type': mimeType,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        file: { display_name: path.basename(audioPath) }
      }),
      signal: initController.signal
    });

    if (!initRes.ok) {
      const { data, rawText } = await parseJsonResponseSafe(initRes);
      const errMsg = data?.error?.message || rawText?.slice(0, 200) || `HTTP ${initRes.status}`;
      throw new Error(`Failed to initiate Gemini File API upload (HTTP ${initRes.status}): ${sanitizeErrorMessage(errMsg, apiKey)}`);
    }

    uploadUrl = initRes.headers.get('x-goog-upload-url');
    if (!uploadUrl) {
      throw new Error('Failed to obtain Gemini File API upload URL');
    }
  } finally {
    clearTimeout(initTimeoutId);
  }

  // 2. Upload file content asynchronously
  const fileStream = await fs.promises.readFile(audioPath);
  const uploadController = new AbortController();
  const uploadTimeoutId = setTimeout(() => uploadController.abort(), timeoutMs);
  try {
    const uploadRes = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        'Content-Length': stats.size.toString(),
        'X-Goog-Upload-Offset': '0',
        'X-Goog-Upload-Command': 'upload, finalize'
      },
      body: fileStream,
      signal: uploadController.signal
    });

    const { data: uploadData, rawText } = await parseJsonResponseSafe(uploadRes);
    if (!uploadRes.ok || uploadData?.error) {
      const errMsg = uploadData?.error?.message || rawText?.slice(0, 200) || `HTTP ${uploadRes.status}`;
      throw new Error(`Gemini File API upload failed (HTTP ${uploadRes.status}): ${sanitizeErrorMessage(errMsg, apiKey)}`);
    }

    if (!uploadData?.file?.uri) {
      throw new Error('Gemini File API upload succeeded but returned no file URI');
    }

    return uploadData.file.uri;
  } finally {
    clearTimeout(uploadTimeoutId);
  }
}

/**
 * Determine whether an error is specific to an unsupported thinkingConfig field
 */
function isThinkingConfigError(httpStatus, message = '') {
  if (httpStatus !== 400) return false;
  return /thinking/i.test(message);
}

/**
 * Parse retry delay seconds from Google RPC RetryInfo, Retry-After header, or error message
 */
function parseRetryDelaySeconds(errorObj, headers, message = '') {
  const details = Array.isArray(errorObj?.details) ? errorObj.details : [];
  for (const detail of details) {
    if (typeof detail?.retryDelay === 'string') {
      const m = detail.retryDelay.match(/^(\d+(?:\.\d+)?)s$/i);
      if (m) return Math.ceil(parseFloat(m[1]));
    }
  }

  const retryAfterHeader = headers?.get ? headers.get('retry-after') : null;
  if (retryAfterHeader) {
    const asNum = Number(retryAfterHeader);
    if (Number.isFinite(asNum) && asNum > 0) {
      return Math.ceil(asNum);
    }
    const asDate = Date.parse(retryAfterHeader);
    if (Number.isFinite(asDate)) {
      const diff = Math.ceil((asDate - Date.now()) / 1000);
      if (diff > 0) return diff;
    }
  }

  const msgMatch = String(message).match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)s/i);
  if (msgMatch) {
    const hours = parseInt(msgMatch[1] || '0', 10);
    const minutes = parseInt(msgMatch[2] || '0', 10);
    const seconds = parseFloat(msgMatch[3] || '0');
    return Math.ceil(hours * 3600 + minutes * 60 + seconds);
  }

  return null;
}

/**
 * Format duration and approximate local reset time for user-facing quota errors
 */
function formatRetryWindow(retryDelaySeconds, resetAtMs) {
  if (!Number.isFinite(retryDelaySeconds) || retryDelaySeconds <= 0) {
    return null;
  }

  const totalSec = Math.ceil(retryDelaySeconds);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  const parts = [];
  if (hours > 0) parts.push(`${hours} hour${hours === 1 ? '' : 's'}`);
  if (minutes > 0) parts.push(`${minutes} minute${minutes === 1 ? '' : 's'}`);
  if (hours === 0 && minutes === 0) parts.push(`${seconds} second${seconds === 1 ? '' : 's'}`);

  let timeText = '';
  if (Number.isFinite(resetAtMs)) {
    const d = new Date(resetAtMs);
    const formattedClock = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    timeText = ` (around ${formattedClock})`;
  }

  return `in about ${parts.join(' ')}${timeText}`;
}

/**
 * Extract structured Gemini QuotaFailure metadata from error.details
 */
function parseQuotaMetadata(errorObj, headers, message = '') {
  const details = Array.isArray(errorObj?.details) ? errorObj.details : [];
  const violations = [];

  for (const detail of details) {
    if (Array.isArray(detail?.violations)) {
      for (const v of detail.violations) {
        violations.push({
          quotaId: v.quotaId || '',
          quotaMetric: v.quotaMetric || '',
          quotaModel: v.quotaDimensions?.model || '',
          quotaValue: v.quotaValue || '',
          description: v.description || ''
        });
      }
    }
  }

  const retryDelaySeconds = parseRetryDelaySeconds(errorObj, headers, message);
  const combinedText = [
    message,
    ...violations.map(v => `${v.quotaId} ${v.quotaMetric} ${v.description}`)
  ].join(' ');

  const isMinuteByViolation = violations.some(v =>
    /perminute|persecond|rpm|tpm/i.test(v.quotaId) || /per minute|per second/i.test(v.description)
  );
  const isDailyByViolation = violations.some(v =>
    /perday|daily|rpd/i.test(v.quotaId) || /per day|daily/i.test(v.description)
  );
  const isDailyByText = /\bper day\b|requests per day|daily.*(?:quota|limit)/i.test(combinedText);
  const isLongRetryQuota = Number.isFinite(retryDelaySeconds) && retryDelaySeconds >= 3600;
  const isDailyQuota = !isMinuteByViolation && (isDailyByViolation || isDailyByText || isLongRetryQuota);

  const isMinuteRateLimit =
    !isDailyQuota &&
    (isMinuteByViolation ||
      /rate limit|per minute|too many requests/i.test(combinedText) ||
      (Number.isFinite(retryDelaySeconds) && retryDelaySeconds < 3600));

  const hasPerModelDimension = violations.some(v => Boolean(v.quotaModel)) || /PerModel/i.test(combinedText);
  const isAccountBillingDisabled =
    !hasPerModelDimension &&
    !isDailyQuota &&
    !isMinuteRateLimit &&
    /billing.*(disabled|not enabled|suspended)|account.*suspended/i.test(combinedText);

  const primaryViolation = violations[0] || {};

  return {
    violations,
    quotaModel: primaryViolation.quotaModel || '',
    quotaId: primaryViolation.quotaId || '',
    quotaMetric: primaryViolation.quotaMetric || '',
    quotaValue: primaryViolation.quotaValue || '',
    retryDelaySeconds,
    isDailyQuota,
    isMinuteRateLimit,
    isAccountBillingDisabled
  };
}

/**
 * Check if a model is currently in daily-quota cooldown
 */
function getExhaustedQuotaEntry(modelName) {
  const entry = exhaustedModelQuotas.get(modelName);
  if (!entry) return null;
  if (Date.now() >= entry.resetAtMs) {
    exhaustedModelQuotas.delete(modelName);
    return null;
  }
  return entry;
}

/**
 * Record daily quota exhaustion for the attempted model and its underlying quotaDimensions.model
 */
function recordDailyQuotaExhaustion(requestedModel, quotaMeta, sanitizedMessage) {
  const hasExplicitResetTime = Number.isFinite(quotaMeta.retryDelaySeconds) && quotaMeta.retryDelaySeconds > 0;
  const cooldownMs = hasExplicitResetTime
    ? quotaMeta.retryDelaySeconds * 1000
    : DEFAULT_UNKNOWN_DAILY_COOLDOWN_MS;
  const resetAtMs = Date.now() + cooldownMs;

  const entry = {
    requestedModel,
    quotaModel: quotaMeta.quotaModel || requestedModel,
    quotaId: quotaMeta.quotaId || '',
    quotaMetric: quotaMeta.quotaMetric || '',
    quotaValue: quotaMeta.quotaValue || '',
    retryDelaySeconds: quotaMeta.retryDelaySeconds,
    hasExplicitResetTime,
    resetAtMs,
    detailedMessage: sanitizedMessage
  };

  exhaustedModelQuotas.set(requestedModel, entry);
  if (quotaMeta.quotaModel) {
    exhaustedModelQuotas.set(quotaMeta.quotaModel, entry);
  }
}

/**
 * Classify a Gemini HTTP/API error to decide whether switching models can help
 */
function classifyGeminiHttpError(httpStatus, errorObj, rawText, apiKey, headers = null) {
  const apiStatus = errorObj?.status || '';
  const rawMessage = errorObj?.message || (rawText ? rawText.slice(0, 400).trim() : '') || `HTTP ${httpStatus}`;
  const message = sanitizeErrorMessage(rawMessage, apiKey);

  // Authentication / authorization errors cannot be fixed by switching models
  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    apiStatus === 'UNAUTHENTICATED' ||
    apiStatus === 'PERMISSION_DENIED' ||
    /api[_ ]?key.*(invalid|not valid|expired|missing)|permission denied/i.test(message)
  ) {
    return {
      httpStatus,
      apiStatus,
      message,
      category: 'auth',
      retryable: false
    };
  }

  // Payload/argument errors (other than model-specific thinkingConfig) cannot be fixed by switching models
  if (httpStatus === 400 || httpStatus === 413 || httpStatus === 422) {
    return {
      httpStatus,
      apiStatus,
      message,
      category: 'bad_request',
      retryable: false
    };
  }

  // Quota / rate-limit errors: distinguish daily per-model quota exhaustion from temporary RPM/TPM rate limits
  if (httpStatus === 429 || apiStatus === 'RESOURCE_EXHAUSTED') {
    const quotaMeta = parseQuotaMetadata(errorObj, headers, message);

    if (quotaMeta.isAccountBillingDisabled) {
      return {
        httpStatus: 429,
        apiStatus: apiStatus || 'RESOURCE_EXHAUSTED',
        message,
        category: 'billing_quota_exhausted',
        quotaMeta,
        retryable: false
      };
    }

    if (quotaMeta.isDailyQuota) {
      return {
        httpStatus: 429,
        apiStatus: apiStatus || 'RESOURCE_EXHAUSTED',
        message,
        category: 'daily_quota_exhausted',
        quotaMeta,
        // Retryable only across *other* models that do not share the exhausted quota bucket
        retryable: true
      };
    }

    return {
      httpStatus: 429,
      apiStatus: apiStatus || 'RESOURCE_EXHAUSTED',
      message,
      category: 'rate_limit',
      quotaMeta,
      retryable: true
    };
  }

  // Model unavailable / overloaded / gateway errors / model not found: fallback can recover
  if (httpStatus === 404 || httpStatus === 408 || httpStatus >= 500 || apiStatus === 'UNAVAILABLE') {
    return {
      httpStatus,
      apiStatus,
      message,
      category: httpStatus === 503 || apiStatus === 'UNAVAILABLE' ? 'service_unavailable' : 'server_error',
      retryable: true
    };
  }

  return {
    httpStatus,
    apiStatus,
    message,
    category: 'unknown',
    retryable: true
  };
}

/**
 * Build payload tailored to model capabilities (applying thinkingBudget: 0 only when supported)
 */
function buildPayloadForModel(basePayload, modelName, allowThinkingOptimization = true) {
  if (!allowThinkingOptimization || !MODELS_SUPPORTING_ZERO_THINKING_BUDGET.has(modelName)) {
    return basePayload;
  }
  return {
    ...basePayload,
    generationConfig: {
      ...(basePayload.generationConfig || {}),
      thinkingConfig: { thinkingBudget: 0 }
    }
  };
}

/**
 * Extract non-thought text output from a Gemini candidate
 */
function extractCandidateText(candidate) {
  const parts = candidate?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) {
    return '';
  }
  const outputTexts = parts
    .filter(p => typeof p?.text === 'string' && !p.thought)
    .map(p => p.text);
  if (outputTexts.length > 0) {
    return outputTexts.join('').trim();
  }
  const fallbackPart = parts.find(p => typeof p?.text === 'string');
  return fallbackPart ? fallbackPart.text.trim() : '';
}

/**
 * Parse JSON from Gemini response text, handling markdown fences or leading prose
 */
function parseJsonFromCandidateText(rawJsonText, expectedType = 'object') {
  const trimmed = (rawJsonText || '').trim();
  if (!trimmed) {
    throw new Error('Empty response text');
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    // Try fenced code block
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch) {
      return JSON.parse(fenceMatch[1].trim());
    }
    // Try extracting outermost JSON object or array
    const openChar = expectedType === 'array' ? '[' : '{';
    const closeChar = expectedType === 'array' ? ']' : '}';
    const startIdx = trimmed.indexOf(openChar);
    const endIdx = trimmed.lastIndexOf(closeChar);
    if (startIdx !== -1 && endIdx > startIdx) {
      return JSON.parse(trimmed.slice(startIdx, endIdx + 1));
    }
    throw new Error(`Failed to parse Gemini response as JSON: ${trimmed.substring(0, 150)}...`);
  }
}

/**
 * Perform a single generateContent request with AbortController timeout and cleanup
 */
async function executeGeminiRequest(modelName, payload, apiKey, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const endpoint = `${GEMINI_API_BASE}/models/${modelName}:generateContent?key=${apiKey}`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    const { data: responseData, rawText } = await parseJsonResponseSafe(response);

    if (!response.ok || responseData?.error) {
      const classified = classifyGeminiHttpError(
        response.status,
        responseData?.error,
        rawText,
        apiKey,
        response.headers
      );
      const err = new Error(
        `HTTP ${classified.httpStatus}${classified.apiStatus ? ` (${classified.apiStatus})` : ''}: ${classified.message}`
      );
      err.httpStatus = classified.httpStatus;
      err.apiStatus = classified.apiStatus;
      err.category = classified.category;
      err.retryable = classified.retryable;
      err.rawMessage = classified.message;
      err.quotaMeta = classified.quotaMeta || null;
      throw err;
    }

    const candidate = responseData?.candidates?.[0];
    const textPart = extractCandidateText(candidate);

    if (candidate && textPart) {
      if (payload.generationConfig?.response_mime_type === 'application/json') {
        try {
          // Verify JSON validity before accepting candidate so fallback models can recover from malformed/thought-only output
          const expected = textPart.trimStart().startsWith('[') ? 'array' : 'object';
          parseJsonFromCandidateText(textPart, expected);
        } catch (jsonErr) {
          const parseErr = new Error(jsonErr.message);
          parseErr.category = 'invalid_json';
          parseErr.retryable = true;
          throw parseErr;
        }
      }
      return candidate;
    }

    const finishReason = candidate?.finishReason || responseData?.promptFeedback?.blockReason || 'EMPTY_RESPONSE';
    const emptyErr = new Error(`Model returned no text output (reason: ${finishReason})`);
    emptyErr.category = 'empty_response';
    emptyErr.retryable = finishReason !== 'SAFETY' && finishReason !== 'PROHIBITED_CONTENT';
    throw emptyErr;
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutErr = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s (${timeoutMs} ms)`);
      timeoutErr.category = 'timeout';
      timeoutErr.retryable = true;
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    if (!err.category) {
      err.message = sanitizeErrorMessage(err.message, apiKey);
      err.category = 'network';
      err.retryable = true;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Build a clear, user-friendly error when all candidate models fail due to quota or rate limits,
 * while preserving the full detailed error on err.detailedMessage for server logs.
 */
function buildFallbackFailureError(attemptErrors, modelCandidates) {
  const detailedSummary = attemptErrors
    .map(a => {
      const metaTags = [
        a.quotaId ? `quotaId=${a.quotaId}` : '',
        a.quotaModel ? `quotaModel=${a.quotaModel}` : '',
        a.skippedFromCache ? 'cached cooldown' : ''
      ].filter(Boolean).join(', ');
      return `${a.model}${metaTags ? ` (${metaTags})` : ''} [${a.category || 'error'}]: ${a.message}`;
    })
    .join(' | ');

  const allDailyQuota =
    attemptErrors.length > 0 &&
    attemptErrors.every(a => a.category === 'daily_quota_exhausted');

  if (allDailyQuota) {
    const withExplicitReset = attemptErrors.filter(a => a.hasExplicitResetTime && Number.isFinite(a.resetAtMs));
    let retrySentence = 'Please wait for the daily quota to reset or enable billing in Google AI Studio.';

    if (withExplicitReset.length > 0) {
      const earliest = withExplicitReset.reduce((min, cur) => (cur.resetAtMs < min.resetAtMs ? cur : min), withExplicitReset[0]);
      const remainingSec = Math.max(1, Math.ceil((earliest.resetAtMs - Date.now()) / 1000));
      const windowText = formatRetryWindow(remainingSec, earliest.resetAtMs);
      if (windowText) {
        retrySentence = `You can retry ${windowText}, or enable billing in Google AI Studio for higher daily limits.`;
      }
    }

    const userMsg = `Gemini API daily Free Tier quota has been exhausted for all configured models (${modelCandidates.join(', ')}). ${retrySentence}`;
    const err = new Error(userMsg);
    err.httpStatus = 429;
    err.category = 'daily_quota_exhausted';
    err.detailedMessage = detailedSummary;
    err.attempts = attemptErrors;
    if (withExplicitReset.length > 0) {
      const earliest = withExplicitReset.reduce((min, cur) => (cur.resetAtMs < min.resetAtMs ? cur : min), withExplicitReset[0]);
      err.retryAfterSeconds = Math.max(1, Math.ceil((earliest.resetAtMs - Date.now()) / 1000));
      err.resetAtIso = new Date(earliest.resetAtMs).toISOString();
    }
    return err;
  }

  const dailyModels = attemptErrors.filter(a => a.category === 'daily_quota_exhausted');
  const otherFailures = attemptErrors.filter(a => a.category !== 'daily_quota_exhausted');

  const allRateOrQuota =
    attemptErrors.length > 0 &&
    attemptErrors.every(a => a.category === 'rate_limit' || a.category === 'daily_quota_exhausted');

  if (allRateOrQuota) {
    const rateLimited = attemptErrors.filter(a => a.category === 'rate_limit');
    const shortestWait = rateLimited
      .map(a => a.retryDelaySeconds)
      .filter(s => Number.isFinite(s) && s > 0)
      .sort((a, b) => a - b)[0];

    const waitHint = shortestWait
      ? ` Please wait about ${shortestWait} seconds and try again.`
      : ' Please wait a minute and try again.';
    const prefix = dailyModels.length > 0
      ? 'Gemini API daily quota is exhausted on some models and temporary rate limits were reached on fallback models.'
      : 'Gemini API temporary rate limit reached across all configured models.';

    const err = new Error(`${prefix}${waitHint}`);
    err.httpStatus = 429;
    err.category = 'rate_limit';
    err.retryAfterSeconds = shortestWait || null;
    err.detailedMessage = detailedSummary;
    err.attempts = attemptErrors;
    return err;
  }

  if (dailyModels.length > 0 && otherFailures.length > 0) {
    const earliestDaily = dailyModels.find(a => a.hasExplicitResetTime && Number.isFinite(a.resetAtMs));
    const resetHint = earliestDaily
      ? ` (${formatRetryWindow(Math.max(1, Math.ceil((earliestDaily.resetAtMs - Date.now()) / 1000)), earliestDaily.resetAtMs)})`
      : '';
    const lastOther = otherFailures[otherFailures.length - 1];
    const userMsg = `Daily Free Tier quota is exhausted on ${dailyModels.map(d => d.model).join(', ')}${resetHint}, and fallback model ${lastOther.model} failed (${lastOther.message}).`;
    const err = new Error(userMsg);
    err.httpStatus = lastOther.httpStatus || 503;
    err.category = lastOther.category || 'service_unavailable';
    err.detailedMessage = detailedSummary;
    err.attempts = attemptErrors;
    return err;
  }

  const last = attemptErrors[attemptErrors.length - 1];
  const finalErr = new Error(
    `All Gemini models failed (${attemptErrors.length} attempted). Last error [${last ? last.model : 'none'}]: ${last ? last.message : 'No candidate'}.`
  );
  finalErr.httpStatus = last?.httpStatus || 500;
  finalErr.category = last?.category || 'unknown';
  finalErr.detailedMessage = detailedSummary;
  finalErr.attempts = attemptErrors;
  return finalErr;
}

/**
 * Robust Gemini model invoker with multi-model fallback, quota cooldown tracking, and configurable timeout
 */
async function callGeminiWithFallback(preferredModel, payload, apiKey, options = {}) {
  const { timeoutMs = getConfig().timeoutMs, modelCandidates: customCandidates } = options;

  const modelCandidates = Array.from(new Set(
    customCandidates || [
      preferredModel,
      'gemini-flash-latest',
      'gemini-3.8-flash',
      'gemini-3.5-flash'
    ]
  )).filter(Boolean);

  const attemptErrors = [];

  for (const m of modelCandidates) {
    // Run each candidate under the shared Gemini concurrency limiter;
    // re-check daily quota cooldown AFTER acquiring a slot to prevent thundering-herd 429 bursts.
    const outcome = await geminiSemaphore.run(async () => {
      const cachedCooldown = getExhaustedQuotaEntry(m);
      if (cachedCooldown) {
        const remainingSec = Math.max(1, Math.ceil((cachedCooldown.resetAtMs - Date.now()) / 1000));
        const skipMsg = `Skipped ${m}: daily quota already exhausted for ${cachedCooldown.quotaModel} (retry in ~${remainingSec}s)`;
        console.warn(skipMsg);
        return {
          skipped: true,
          errorRecord: {
            model: m,
            category: 'daily_quota_exhausted',
            httpStatus: 429,
            message: cachedCooldown.detailedMessage || skipMsg,
            quotaId: cachedCooldown.quotaId || '',
            quotaModel: cachedCooldown.quotaModel || m,
            retryDelaySeconds: remainingSec,
            hasExplicitResetTime: cachedCooldown.hasExplicitResetTime,
            resetAtMs: cachedCooldown.resetAtMs,
            skippedFromCache: true
          }
        };
      }

      const modelPayload = buildPayloadForModel(payload, m, true);
      try {
        console.log(`Calling Gemini API with model: ${m} (timeout: ${timeoutMs} ms)...`);
        const candidate = await executeGeminiRequest(m, modelPayload, apiKey, timeoutMs);
        return { ok: true, candidate };
      } catch (err) {
        // If thinkingConfig caused a 400 on a model, retry that model once without thinkingConfig
        if (modelPayload !== payload && isThinkingConfigError(err.httpStatus, err.rawMessage || err.message)) {
          try {
            console.warn(`Model ${m} rejected thinkingConfig; retrying ${m} without thinkingConfig...`);
            const candidate = await executeGeminiRequest(m, payload, apiKey, timeoutMs);
            return { ok: true, candidate };
          } catch (retryErr) {
            err = retryErr;
          }
        }
        if (err.category === 'daily_quota_exhausted' && err.quotaMeta) {
          recordDailyQuotaExhaustion(m, err.quotaMeta, sanitizeErrorMessage(err.message, apiKey));
        }
        return { ok: false, err };
      }
    });

    if (outcome.ok) {
      return outcome.candidate;
    }

    if (outcome.skipped) {
      attemptErrors.push(outcome.errorRecord);
      continue;
    }

    const err = outcome.err;
    const safeMsg = sanitizeErrorMessage(err.message, apiKey);

    if (err.category === 'daily_quota_exhausted' && err.quotaMeta) {
      const recorded = getExhaustedQuotaEntry(m);
      attemptErrors.push({
        model: m,
        category: 'daily_quota_exhausted',
        httpStatus: 429,
        message: safeMsg,
        quotaId: err.quotaMeta.quotaId || '',
        quotaModel: err.quotaMeta.quotaModel || m,
        retryDelaySeconds: err.quotaMeta.retryDelaySeconds,
        hasExplicitResetTime: recorded ? recorded.hasExplicitResetTime : false,
        resetAtMs: recorded ? recorded.resetAtMs : null
      });
      console.warn(
        `Model ${m} daily quota exhausted (quotaModel=${err.quotaMeta.quotaModel || m}, quotaId=${err.quotaMeta.quotaId || 'unknown'}, limit=${err.quotaMeta.quotaValue || 'unknown'}, retryDelay=${err.quotaMeta.retryDelaySeconds || 'unknown'}s): ${safeMsg}`
      );
      continue;
    }

    attemptErrors.push({
      model: m,
      category: err.category,
      httpStatus: err.httpStatus,
      message: safeMsg,
      retryDelaySeconds: err.quotaMeta?.retryDelaySeconds || null
    });
    console.warn(`Model ${m} failed [${err.category || 'error'}]: ${safeMsg}`);

    if (err.retryable === false) {
      const nonRetryErr = new Error(`Gemini API ${err.category} error on ${m}: ${safeMsg}`);
      nonRetryErr.httpStatus = err.httpStatus;
      nonRetryErr.category = err.category;
      nonRetryErr.detailedMessage = safeMsg;
      nonRetryErr.attempts = attemptErrors;
      throw nonRetryErr;
    }
  }

  throw buildFallbackFailureError(attemptErrors, modelCandidates);
}

/**
 * Transcribe audio using Google Gemini
 */
async function transcribeAudio(audioPath, options = {}) {
  const { apiKey, model, timeoutMs: baseTimeoutMs } = getConfig();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server. Please check server/.env file.');
  }

  const {
    spokenLanguage = 'auto',
    mode = 'cleaned', // 'cleaned' or 'verbatim'
    videoDuration = 0,
    timeoutMs: customTimeoutMs,
    modelCandidates
  } = options;

  const requestTimeoutMs = customTimeoutMs || computeGeminiTimeoutMs(videoDuration, baseTimeoutMs);

  const audioStats = await fs.promises.stat(audioPath);
  const audioSizeBytes = audioStats.size;

  let audioPart;
  if (audioSizeBytes > 15 * 1024 * 1024) {
    console.log(`Audio size is ${(audioSizeBytes / (1024 * 1024)).toFixed(2)} MB; uploading via Gemini File API...`);
    const fileUri = await uploadToGeminiFileAPI(audioPath, apiKey, requestTimeoutMs);
    audioPart = {
      file_data: {
        file_uri: fileUri,
        mime_type: 'audio/mp3'
      }
    };
  } else {
    const audioBuffer = await fs.promises.readFile(audioPath);
    const audioBase64 = audioBuffer.toString('base64');
    audioPart = {
      inline_data: {
        mime_type: 'audio/mp3',
        data: audioBase64
      }
    };
  }

  const modeInstruction = mode === 'verbatim'
    ? 'Preserve exact spoken words, repetitions, and vocalizations as faithfully as possible without summarizing.'
    : 'Clean unnecessary conversational filler words (e.g., "um", "uh", "you know", "like" when used as filler, stutters) while preserving complete original meaning, proper nouns, numbers, technical terms, and natural flow.';

  const languageInstruction = spokenLanguage && spokenLanguage.toLowerCase() !== 'auto'
    ? `The spoken language in this audio is ${spokenLanguage}. Transcribe accurately in ${spokenLanguage}.`
    : 'Detect the primary spoken language and state it in the "detectedLanguage" field.';

  const prompt = `You are a professional audio transcriber and subtitle synchronizer.
Task: Transcribe the dialogue in the provided audio file with accurate timestamps for subtitle generation.

Instructions:
1. ${languageInstruction}
2. ${modeInstruction}
3. Segment the speech into natural subtitle lines (typically 1 to 2 short sentences or phrases, 2 to 7 seconds each).
4. For every segment, provide accurate "start" and "end" timestamps in seconds (decimal numbers/floats).
5. Segments must be strictly chronological, with end > start.
6. Do NOT invent dialogue. Transcribe actual spoken content.

Return ONLY a valid JSON object matching this exact schema:
{
  "detectedLanguage": "string (name of spoken language)",
  "segments": [
    {
      "start": 0.0,
      "end": 2.5,
      "text": "Subtitle text here"
    }
  ]
}`;

  const payload = {
    contents: [
      {
        parts: [
          { text: prompt },
          audioPart
        ]
      }
    ],
    generationConfig: {
      response_mime_type: 'application/json',
      temperature: 0.2
    }
  };

  const candidate = await callGeminiWithFallback(model, payload, apiKey, {
    timeoutMs: requestTimeoutMs,
    modelCandidates
  });
  const rawJsonText = extractCandidateText(candidate);
  if (!rawJsonText) {
    throw new Error('Gemini returned an empty response for audio transcription. No speech could be recognized.');
  }

  const parsed = parseJsonFromCandidateText(rawJsonText, 'object');

  if (!parsed.segments || !Array.isArray(parsed.segments) || parsed.segments.length === 0) {
    throw new Error('Gemini did not detect any spoken dialogue segments in the audio.');
  }

  // Validate and sanitize segments
  const validSegments = validateAndAlignSegments(parsed.segments, videoDuration);

  return {
    detectedLanguage: parsed.detectedLanguage || spokenLanguage || 'English',
    segments: validSegments
  };
}

/**
 * Translate subtitle segments using Gemini while strictly preserving timestamps
 */
async function translateSegments(segments, sourceLanguage, targetLanguage, options = {}) {
  if (!targetLanguage || targetLanguage.toLowerCase() === 'original' || 
      (sourceLanguage && sourceLanguage.toLowerCase() === targetLanguage.toLowerCase())) {
    return segments;
  }

  const { apiKey, model, timeoutMs: baseTimeoutMs } = getConfig();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const requestTimeoutMs = options.timeoutMs || computeGeminiTimeoutMs(segments.length * 2, baseTimeoutMs);

  const prompt = `You are an expert multilingual subtitle translator.
Translate the text of the following subtitle segments from "${sourceLanguage || 'the original language'}" into "${targetLanguage}".

CRITICAL RULES:
1. Translate accurately into natural, culturally fluent ${targetLanguage}.
2. Strictly PRESERVE the exact "start" and "end" timestamps for each segment.
3. Keep the exact same number of segments in the same order.
4. Do NOT omit spoken information or add invented context.
5. Preserve names, numbers, acronyms, and formatting.

Input segments:
${JSON.stringify(segments, null, 2)}

Return strictly a JSON array of the updated segments matching this schema:
[
  {
    "start": 0.0,
    "end": 2.5,
    "text": "Translated subtitle text in ${targetLanguage}"
  }
]`;

  const payload = {
    contents: [
      {
        parts: [{ text: prompt }]
      }
    ],
    generationConfig: {
      response_mime_type: 'application/json',
      temperature: 0.3
    }
  };

  const candidate = await callGeminiWithFallback(model, payload, apiKey, {
    timeoutMs: requestTimeoutMs,
    modelCandidates: options.modelCandidates
  });
  const rawJsonText = extractCandidateText(candidate);
  if (!rawJsonText) {
    throw new Error('Gemini returned an empty translation response.');
  }

  const translatedArray = parseJsonFromCandidateText(rawJsonText, 'array');

  if (Array.isArray(translatedArray)) {
    // Map with original timestamps to prevent any model drifting
    return segments.map((orig, i) => ({
      start: orig.start,
      end: orig.end,
      text: translatedArray[i]?.text || orig.text
    }));
  }

  return segments;
}

/**
 * Validate, clean, sort, and align subtitle segments
 */
function validateAndAlignSegments(segments = [], videoDuration = 0) {
  if (!Array.isArray(segments)) return [];

  const cleaned = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg || !seg.text || !seg.text.trim()) continue;

    let start = parseFloat(seg.start);
    let end = parseFloat(seg.end);

    if (isNaN(start) || start < 0) start = 0;
    if (isNaN(end) || end <= start) end = start + 2.0;

    // Cap at video duration if known and positive
    if (videoDuration > 0 && start >= videoDuration) {
      continue;
    }
    if (videoDuration > 0 && end > videoDuration) {
      end = videoDuration;
    }

    cleaned.push({
      id: `seg_${i + 1}`,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      text: seg.text.trim()
    });
  }

  // Sort by start timestamp ascending
  cleaned.sort((a, b) => a.start - b.start);

  // Smooth out overlaps
  for (let i = 0; i < cleaned.length - 1; i++) {
    if (cleaned[i].end > cleaned[i + 1].start) {
      if (cleaned[i + 1].start > cleaned[i].start + 0.5) {
        cleaned[i].end = cleaned[i + 1].start;
      } else {
        cleaned[i + 1].start = cleaned[i].end;
      }
    }
  }

  return cleaned;
}

module.exports = {
  testGeminiConnection,
  transcribeAudio,
  translateSegments,
  validateAndAlignSegments,
  callGeminiWithFallback,
  computeGeminiTimeoutMs,
  sanitizeErrorMessage,
  classifyGeminiHttpError,
  clearQuotaCache,
  getQuotaStatus,
  getGeminiConcurrencyStats: () => geminiSemaphore.getStats()
};
