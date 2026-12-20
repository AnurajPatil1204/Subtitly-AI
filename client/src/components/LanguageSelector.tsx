import React, { useState } from 'react';
import { Languages, Sparkles, Filter, ChevronDown, Check, Loader2, Wand2 } from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../utils/subtitleUtils';

interface LanguageSelectorProps {
  spokenLanguage: string;
  onSpokenLanguageChange: (lang: string) => void;
  subtitleLanguage: string;
  onSubtitleLanguageChange: (lang: string) => void;
  subtitleMode: 'cleaned' | 'verbatim';
  onSubtitleModeChange: (mode: 'cleaned' | 'verbatim') => void;
  onGenerateClick: () => void;
  isProcessing: boolean;
  canProcess: boolean;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  spokenLanguage,
  onSpokenLanguageChange,
  subtitleLanguage,
  onSubtitleLanguageChange,
  subtitleMode,
  onSubtitleModeChange,
  onGenerateClick,
  isProcessing,
  canProcess
}) => {
  const [spokenSearch, setSpokenSearch] = useState('');
  const [subtitleSearch, setSubtitleSearch] = useState('');

  const filteredSpoken = SUPPORTED_LANGUAGES.filter(l =>
    l.name.toLowerCase().includes(spokenSearch.toLowerCase()) ||
    (l.nativeName && l.nativeName.toLowerCase().includes(spokenSearch.toLowerCase()))
  );

  const filteredSubtitle = SUPPORTED_LANGUAGES.filter(l =>
    l.name.toLowerCase().includes(subtitleSearch.toLowerCase()) ||
    (l.nativeName && l.nativeName.toLowerCase().includes(subtitleSearch.toLowerCase()))
  );

  return (
    <div className="settings-grid">
      {/* 1. Spoken Language Selector */}
      <div className="setting-group">
        <label className="setting-label">
          <Languages size={15} style={{ color: 'var(--primary-light)' }} />
          <span>Spoken Language</span>
        </label>
        <div className="custom-select-wrap">
          <select
            className="select-input"
            value={spokenLanguage}
            onChange={(e) => onSpokenLanguageChange(e.target.value)}
            disabled={isProcessing}
          >
            <option value="auto">⚡ Automatic Language Detection</option>
            {filteredSpoken.map((lang) => (
              <option key={`spoken-${lang.code}`} value={lang.name}>
                {lang.name} {lang.nativeName && lang.nativeName !== lang.name ? `(${lang.nativeName})` : ''}
              </option>
            ))}
          </select>
          <ChevronDown size={16} className="select-arrow" />
        </div>
      </div>

      {/* 2. Subtitle Language Selector */}
      <div className="setting-group">
        <label className="setting-label">
          <Sparkles size={15} style={{ color: 'var(--accent-cyan)' }} />
          <span>Subtitle Language</span>
        </label>
        <div className="custom-select-wrap">
          <select
            className="select-input"
            value={subtitleLanguage}
            onChange={(e) => onSubtitleLanguageChange(e.target.value)}
            disabled={isProcessing}
          >
            <option value="auto">Same as Spoken Speech (Transcription)</option>
            {filteredSubtitle.map((lang) => (
              <option key={`sub-${lang.code}`} value={lang.name}>
                {lang.name} {lang.nativeName && lang.nativeName !== lang.name ? `(${lang.nativeName})` : ''}
              </option>
            ))}
          </select>
          <ChevronDown size={16} className="select-arrow" />
        </div>
      </div>

      {/* 3. Subtitle Mode: Cleaned vs. Verbatim */}
      <div className="setting-group">
        <label className="setting-label">
          <Filter size={15} style={{ color: 'var(--primary-light)' }} />
          <span>Subtitle Formatting Mode</span>
        </label>
        <div className="mode-toggle-group">
          <button
            type="button"
            className={`mode-toggle-btn ${subtitleMode === 'cleaned' ? 'active' : ''}`}
            onClick={() => onSubtitleModeChange('cleaned')}
            disabled={isProcessing}
            title="Intelligently removes filler words ('um', 'uh', repetitive stutters) while keeping sentence meaning intact."
          >
            Cleaned (No Fillers)
          </button>
          <button
            type="button"
            className={`mode-toggle-btn ${subtitleMode === 'verbatim' ? 'active' : ''}`}
            onClick={() => onSubtitleModeChange('verbatim')}
            disabled={isProcessing}
            title="Preserves spoken wording verbatim, including conversational pauses and exact wording."
          >
            Verbatim Speech
          </button>
        </div>
      </div>

      {/* 4. Action Button */}
      <div className="setting-group" style={{ justifyContent: 'flex-end' }}>
        <button
          type="button"
          className="btn btn-primary btn-lg"
          onClick={onGenerateClick}
          disabled={!canProcess || isProcessing}
          style={{ width: '100%', height: '48px' }}
        >
          {isProcessing ? (
            <>
              <Loader2 size={18} className="spinner" />
              <span>Processing video...</span>
            </>
          ) : (
            <>
              <Wand2 size={18} />
              <span>Generate AI Subtitles</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
