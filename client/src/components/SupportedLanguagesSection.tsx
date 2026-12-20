import React, { useState } from 'react';
import { Search, Globe2, Sparkles } from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../utils/subtitleUtils';

export const SupportedLanguagesSection: React.FC = () => {
  const [search, setSearch] = useState('');

  const filtered = SUPPORTED_LANGUAGES.filter(
    (l) =>
      l.name.toLowerCase().includes(search.toLowerCase()) ||
      (l.nativeName && l.nativeName.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <section id="languages" className="languages-section">
      <div className="container">
        <div className="section-header">
          <span className="badge badge-primary section-tag">Global Audience</span>
          <h2 className="section-title">
            Supported <span className="text-gradient">Languages</span>
          </h2>
          <p>
            Powered by multilingual AI intelligence. Transcribe and translate
            across 26+ major languages with authentic cultural phrasing and accurate accents.
          </p>

          <div className="language-search-wrap">
            <Search size={16} className="language-search-icon" />
            <input
              type="text"
              placeholder="Search supported language..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="language-search-input"
              aria-label="Search supported languages"
            />
          </div>
        </div>

        <div className="languages-grid">
          {filtered.map((lang) => (
            <div key={lang.code} className="language-card">
              <span className="lang-name">{lang.name}</span>
              <span className="lang-native">{lang.nativeName}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
