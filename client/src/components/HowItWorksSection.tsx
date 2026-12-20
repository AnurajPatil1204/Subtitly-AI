import React from 'react';
import { UploadCloud, Languages, Wand2, PlayCircle, Download } from 'lucide-react';

export const HowItWorksSection: React.FC = () => {
  const steps = [
    {
      num: 1,
      icon: UploadCloud,
      title: 'Upload Video',
      description: 'Drag & drop any MP4, MOV, WEBM, or MKV video up to 200 MB.'
    },
    {
      num: 2,
      icon: Languages,
      title: 'Select Languages',
      description: 'Choose spoken language (or auto-detect) and desired subtitle language.'
    },
    {
      num: 3,
      icon: Wand2,
      title: 'Generate Subtitles',
      description: 'Our AI pipeline extracts audio, transcribes dialogue, and aligns timestamps.'
    },
    {
      num: 4,
      icon: PlayCircle,
      title: 'Edit & Preview',
      description: 'Adjust subtitles, tweak font sizes, colors, and preview live in the player.'
    },
    {
      num: 5,
      icon: Download,
      title: 'Download Video',
      description: 'Burn subtitles into your MP4 with FFmpeg or export SRT, VTT, and TXT.'
    }
  ];

  return (
    <section id="how-it-works" className="how-it-works-section">
      <div className="container">
        <div className="section-header">
          <span className="badge badge-info section-tag">Seamless Workflow</span>
          <h2 className="section-title">
            How It <span className="text-gradient">Works</span>
          </h2>
          <p>
            Generate publication-ready subtitled videos in 5 intuitive steps.
          </p>
        </div>

        <div className="steps-timeline-grid">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <div key={step.num} className="step-box">
                <div className="step-num-badge">
                  {step.num}
                </div>
                <div style={{ color: 'var(--primary-light)', marginBottom: '0.75rem', display: 'flex', justifyContent: 'center' }}>
                  <Icon size={26} />
                </div>
                <h4 style={{ fontSize: '1.05rem', marginBottom: '0.4rem', fontWeight: 700 }}>
                  {step.title}
                </h4>
                <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                  {step.description}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
