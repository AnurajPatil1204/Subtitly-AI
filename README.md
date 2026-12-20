# Subtitly AI – AI-Powered Subtitle Generator

Subtitly AI is a full-stack web application that lets users upload videos, generate synchronized subtitles using AI, translate subtitles into multiple languages, preview and edit them in real time, and download videos with permanently embedded subtitles.

## Features

- **Video Upload:** Upload MP4, MOV, WEBM, or MKV videos up to 200 MB (validated with FFprobe to verify an audio track is present), or try the built-in sample videos.
- **AI-Powered Transcription:** Extracts audio using FFmpeg and transcribes spoken dialogue with timestamps using the Google Gemini API. Includes automatic spoken-language detection and cleaned or verbatim subtitle modes.
- **Subtitle Generation & Editing:** Generates chronological subtitle segments that can be edited, filtered, added, deleted, or restored to the original AI output in the browser.
- **Multi-Language Translation:** Translates subtitle segments into multiple languages while preserving the original start and end timestamps.
- **Video Preview with Subtitles:** Interactive HTML5 video player with synchronized subtitle overlay, seeking via HTTP range streaming, speed/volume controls, and live appearance customization (font size, text color, background color/opacity, and vertical position).
- **Permanent Subtitle Embedding (FFmpeg):** Burns styled subtitles directly into MP4 video frames using server-side FFmpeg and ASS formatting, while keeping the original audio track intact.
- **Multiple Export Options:** Download the subtitled MP4 video or export standalone `.srt`, `.vtt`, and `.txt` subtitle/transcript files.
- **Secure Job-Based Video Access:** Assigns each uploaded video a unique UUID job ID and a signed HMAC access token scoped to that job, protecting streaming, status checks, processing, rendering, and downloads.
- **Automatic Temporary File Cleanup:** Sweeps expired uploads, temporary files, and rendered outputs automatically on startup and at periodic intervals while skipping active jobs and open streams.
- **User-Friendly Error Handling:** Returns clear, non-technical error messages to users while keeping sanitized diagnostic details in server logs.
- **Responsive Design:** Adapts across mobile phones, tablets, laptops, and desktop monitors with a collapsible mobile navigation menu and dark/light theme support.

## Technologies Used

**Frontend (`client/`)**
- React 18
- TypeScript
- Vite
- CSS (custom responsive stylesheet with dark/light themes)
- Lucide React (icons)

**Backend (`server/`)**
- Node.js
- Express.js
- Multer (file uploads)
- Dotenv (environment configuration)
- CORS
- Google Gemini API (`v1beta` REST API via `fetch`)
- FFmpeg & FFprobe (audio extraction, stream probing, and subtitle burn-in)

**Root Tooling**
- Concurrently (runs backend and frontend together)

## Project Structure

```text
Subtitly-AI/
├── client/
│   ├── public/
│   │   └── samples/              # Built-in sample demo videos
│   ├── src/
│   │   ├── components/           # Navbar, Hero, UploadArea, LanguageSelector,
│   │   │                         # ProcessingPipeline, VideoPlayerWithSubtitles,
│   │   │                         # SubtitleEditor, SubtitleStyler, DownloadSection,
│   │   │                         # Modals, Footer, and info sections
│   │   ├── types/                # Shared TypeScript interfaces
│   │   ├── utils/                # Subtitle formatting and language helpers
│   │   ├── App.tsx               # Main application workflow
│   │   ├── index.css             # Theme variables and responsive styles
│   │   └── main.tsx              # React entry point
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts
├── server/
│   ├── services/
│   │   ├── ffmpegService.js      # FFprobe validation, audio extraction, burn-in, cleanup
│   │   ├── geminiService.js      # Gemini transcription, translation, fallback & quota handling
│   │   ├── security.js           # UUID IDs, HMAC tokens, Range validation, concurrency helpers
│   │   └── subtitleFormatter.js  # SRT, VTT, TXT, and ASS subtitle builders
│   ├── .env.example              # Backend environment template
│   ├── index.js                  # Express API server and route handlers
│   └── package.json
├── .env.example                  # Root environment template
├── .gitignore
├── package.json                  # Root scripts
└── README.md
```

## Installation and Setup

### Prerequisites

- **Node.js** v18 or higher (v20+ recommended)
- **npm**
- **FFmpeg and FFprobe** installed and available in your system `PATH`
- A **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/)

### 1. Clone the Repository

```bash
git clone <your-repository-url>
cd <project-folder>
```

### 2. Install Dependencies

Install dependencies for the root workspace, backend, and frontend:

```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 3. Configure Environment Variables

Copy `server/.env.example` to `server/.env` and add your Gemini API key:

```bash
cp server/.env.example server/.env
```

On Windows PowerShell:

```powershell
Copy-Item server\.env.example server\.env
```

Open `server/.env` and set at least `GEMINI_API_KEY`.

### 4. Start the Application

Start both the backend (`http://localhost:5000`) and frontend (`http://localhost:5173`) together:

```bash
npm start
```

Open `http://localhost:5173` in your browser.

#### Other Available Scripts

- `npm run dev` — Starts both server (with `node --watch`) and client in development mode. *(Note: on Windows, `npm start` is recommended for processing and rendering because file writes inside `server/` can trigger watch restarts.)*
- `npm run start:server` — Starts only the backend server.
- `npm run dev:server` — Starts only the backend server in watch mode.
- `npm run dev:client` — Starts only the Vite frontend dev server.
- `npm run build:client` — Type-checks and builds the frontend bundle in `client/dist/`.

## Environment Variables

Configure these in `server/.env` (see `server/.env.example` for placeholders):

### Required

| Variable | Description |
| --- | --- |
| `GEMINI_API_KEY` | Your Google Gemini API key used server-side for transcription and translation. |

### Optional

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5000` | Port the Express backend listens on. |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Preferred Gemini model ID (with automatic fallback to configured flash models). |
| `GEMINI_TIMEOUT_MS` | `120000` | Base request timeout in milliseconds for Gemini API calls (scaled for longer media). |
| `MAX_UPLOAD_SIZE` | `209715200` | Maximum allowed video upload size in bytes (200 MB). |
| `JOB_TOKEN_SECRET` | Random per process | Secret (16+ characters) used to sign job-access tokens. Set this to keep tokens valid across server restarts. |
| `ALLOWED_ORIGIN` | `*` | Comma-separated list of allowed CORS origins. |
| `FILE_RETENTION_MS` | `7200000` | How long uploaded and generated files are kept before automatic cleanup (2 hours). |
| `MAX_CONCURRENT_UPLOADS` | `5` | Maximum simultaneous video uploads. |
| `MAX_CONCURRENT_PROBES` | `4` | Maximum simultaneous FFprobe validations. |
| `MAX_CONCURRENT_EXTRACTS` | `2` | Maximum simultaneous FFmpeg audio extractions. |
| `MAX_CONCURRENT_RENDERS` | `1` | Maximum simultaneous FFmpeg subtitle burn-in renders. |
| `MAX_CONCURRENT_GEMINI_REQUESTS` | `2` | Maximum simultaneous Gemini API requests. |
| `FFMPEG_THREADS` | Half of CPU cores (max `4`) | Thread limit passed to FFmpeg during video rendering. |
| `FFPROBE_TIMEOUT_MS` | `30000` | Timeout in milliseconds for FFprobe validation. |
| `FFMPEG_EXTRACT_TIMEOUT_MS` | `180000` | Timeout in milliseconds for audio extraction. |
| `FFMPEG_RENDER_TIMEOUT_MS` | `600000` | Timeout in milliseconds for subtitle burn-in rendering. |
| `FFMPEG_MAX_BUFFER_BYTES` | `10485760` | Maximum stdout/stderr buffer size for FFmpeg/FFprobe processes (10 MB). |

Never commit `server/.env` or real API keys to version control.

## How to Use

1. **Upload a video:** Drag and drop an MP4, MOV, WEBM, or MKV file (up to 200 MB) into the workspace, browse from your device, or load a sample video.
2. **Select languages and mode:** Choose the spoken language (or leave on automatic detection), select your target subtitle language, and pick either **Cleaned (No Fillers)** or **Verbatim Speech**.
3. **Generate subtitles:** Click **Generate AI Subtitles** and follow the live processing pipeline through audio extraction, transcription, optional translation, and timestamp alignment.
4. **Preview and edit:** Play the video with the synchronized subtitle overlay, adjust subtitle styling (font size, colors, box opacity, position), and edit text or timestamps in the subtitle editor.
5. **Download the result:** Click **Download Video with Subtitles** to permanently embed the subtitles with FFmpeg and download the final MP4, or export standalone `.srt`, `.vtt`, or `.txt` files.

## Important Notes

- **Gemini API Access Required:** A valid Google Gemini API key is required for speech-to-text transcription and translation. Free Tier API keys have strict daily request quotas; when a daily quota is reached, processing will be unavailable until the quota resets or billing is enabled.
- **Processing Time:** Transcription, translation, and FFmpeg video rendering times depend on video length, resolution, file size, hardware resources, and Gemini API availability.
- **Temporary Storage:** Uploaded videos, extracted audio, subtitle files, and rendered MP4s are stored temporarily on the server and deleted automatically according to `FILE_RETENTION_MS` (default: 2 hours).
- **Server-Side Security:** API keys stay exclusively on the backend and are never exposed to the browser. Never expose `server/.env` publicly.

## Author

Created by the repository author.
