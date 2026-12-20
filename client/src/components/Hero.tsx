import React from 'react';
import { Sparkles, ArrowRight, Zap, ShieldCheck, Languages, Film } from 'lucide-react';

interface HeroProps {
  onGenerateClick: () => void;
  onExploreClick: () => void;
}

export const Hero: React.FC<HeroProps> = ({ onGenerateClick, onExploreClick }) => {
  return (
    <section className="hero-section">
      <div className="container">
        {/* Badge */}
        <div className="hero-badge-wrap">
          <span className="badge badge-primary">
            <Zap size={13} />
            <span>Powered by AI Speech Recognition</span>
          </span>
        </div>

        {/* Headline */}
        <h1 className="hero-title">
          Your Videos. Any Language.{' '}
          <span className="text-gradient">Perfect Subtitles.</span>
        </h1>

        {/* Description */}
        <p className="hero-description">
          Generate, translate, customize, and download videos with synchronized subtitles
          using AI. Clean filler words, edit text in real time, and export hardcoded MP4s effortlessly.
        </p>

        {/* CTA Buttons */}
        <div className="hero-cta-group">
          <button onClick={onGenerateClick} className="btn btn-primary btn-lg">
            <Sparkles size={18} />
            <span>Generate Subtitles</span>
            <ArrowRight size={18} />
          </button>
          <button onClick={onExploreClick} className="btn btn-secondary btn-lg">
            <span>Explore Features</span>
          </button>
        </div>

        {/* Highlight Stats Row */}
        <div className="hero-stats-row">
          <div className="hero-stat-item">
            <Film size={18} className="hero-stat-icon" />
            <span>Up to <strong>200 MB</strong> Video Upload</span>
          </div>
          <div className="hero-stat-item">
            <Languages size={18} className="hero-stat-icon" />
            <span><strong>25+ Languages</strong> Translated</span>
          </div>
          <div className="hero-stat-item">
            <ShieldCheck size={18} className="hero-stat-icon" />
            <span>Secure <strong>Server-Side</strong> AI Processing</span>
          </div>
        </div>
      </div>
    </section>
  );
};
