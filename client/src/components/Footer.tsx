import React from 'react';
import { Video, Heart } from 'lucide-react';

interface FooterProps {
  onOpenPrivacy: () => void;
  onOpenTerms: () => void;
  onOpenContact: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  onOpenPrivacy,
  onOpenTerms,
  onOpenContact
}) => {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-top">
          {/* Brand info */}
          <div className="footer-brand">
            <div className="logo-brand">
              <div className="logo-icon-wrap">
                <Video size={20} />
              </div>
              <span>
                Subtitly<span className="text-gradient">.AI</span>
              </span>
            </div>
            <p>
              Next-generation AI subtitle generation, multilingual translation, and
              video burn-in studio powered by modern AI.
            </p>
          </div>

          {/* Product links */}
          <div className="footer-col">
            <h4>Product</h4>
            <ul className="footer-links">
              <li><a href="#features">Features</a></li>
              <li><a href="#how-it-works">How It Works</a></li>
              <li><a href="#languages">Supported Languages</a></li>
              <li><a href="#workspace">Studio Workspace</a></li>
            </ul>
          </div>

          {/* Capabilities */}
          <div className="footer-col">
            <h4>Technology</h4>
            <ul className="footer-links">
              <li><span style={{ color: 'var(--text-muted)' }}>AI Speech & Translation</span></li>
              <li><span style={{ color: 'var(--text-muted)' }}>FFmpeg Audio/Video Engine</span></li>
              <li><span style={{ color: 'var(--text-muted)' }}>SubStation Alpha (ASS)</span></li>
              <li><span style={{ color: 'var(--text-muted)' }}>SRT & WebVTT Generator</span></li>
            </ul>
          </div>

          {/* Legal & Info */}
          <div className="footer-col">
            <h4>Legal & Support</h4>
            <ul className="footer-links">
              <li><button onClick={onOpenPrivacy}>Privacy Policy</button></li>
              <li><button onClick={onOpenTerms}>Terms of Service</button></li>
              <li><button onClick={onOpenContact}>Contact & Support</button></li>
            </ul>
          </div>
        </div>

        <div className="footer-bottom">
          <span>
            © {new Date().getFullYear()} Subtitly AI Studio. All rights reserved.
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
            Built with AI & FFmpeg
          </span>
        </div>
      </div>
    </footer>
  );
};
