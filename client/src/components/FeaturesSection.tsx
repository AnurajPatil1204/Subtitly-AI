import React from 'react';
import {
  Sparkles,
  Languages,
  Clock,
  Edit3,
  Film,
  ShieldCheck
} from 'lucide-react';

export const FeaturesSection: React.FC = () => {
  const features = [
    {
      icon: Sparkles,
      title: 'AI Speech Intelligence',
      description:
        'Uses advanced multimodal AI to transcribe conversational dialogue with extraordinary accuracy and clarity.'
    },
    {
      icon: Languages,
      title: '25+ Multilingual Translations',
      description:
        'Translate transcripts into Hindi, Marathi, Gujarati, Spanish, French, German, Japanese, and dozens more while preserving tone and context.'
    },
    {
      icon: Clock,
      title: 'Audio-Aligned Synchronization',
      description:
        'Calculates precise segment-level timestamps so subtitle frames match the speaker’s exact cadence without drifting over long videos.'
    },
    {
      icon: Edit3,
      title: 'Live In-Browser Subtitle Editor',
      description:
        'Quickly fine-tune transcriptions, correct terminology, customize fonts and colors, and preview updates immediately over the video.'
    },
    {
      icon: Film,
      title: 'Permanent Hardcoded Burn-In',
      description:
        'Renders subtitles directly into the video pixels with FFmpeg, ensuring subtitles appear on any television, phone, or social media platform.'
    },
    {
      icon: ShieldCheck,
      title: 'Server-Side Enterprise Security',
      description:
        'API credentials never touch the browser. Uploads are processed securely in temporary sandbox storage and automatically cleaned.'
    }
  ];

  return (
    <section id="features" className="features-section">
      <div className="container">
        <div className="section-header">
          <span className="badge badge-primary section-tag">Engineered for Creators</span>
          <h2 className="section-title">
            Everything You Need for <span className="text-gradient">Flawless Subtitles</span>
          </h2>
          <p>
            From high-definition audio extraction to automated multilingual translation and
            frame-by-frame rendering, our pipeline handles every step.
          </p>
        </div>

        <div className="features-grid">
          {features.map((feat, idx) => {
            const Icon = feat.icon;
            return (
              <div key={idx} className="feature-card">
                <div className="feature-icon-box">
                  <Icon size={24} />
                </div>
                <h3 className="feature-title">{feat.title}</h3>
                <p className="feature-text">{feat.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
