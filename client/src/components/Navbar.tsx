import React, { useState, useEffect } from 'react';
import { Sparkles, Sun, Moon, Video, Menu, X } from 'lucide-react';
import { GeminiStatus } from '../types';

interface NavbarProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  geminiStatus: GeminiStatus | null;
  onGetStartedClick: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  theme,
  onToggleTheme,
  geminiStatus,
  onGetStartedClick
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth > 960) {
        setMobileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleNavAction = () => {
    setMobileMenuOpen(false);
  };

  const handleCtaClick = () => {
    setMobileMenuOpen(false);
    onGetStartedClick();
  };

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        {/* Brand */}
        <a href="#" className="logo-brand" onClick={handleNavAction}>
          <div className="logo-icon-wrap">
            <Video size={22} />
          </div>
          <span>
            Subtitly<span className="text-gradient">.AI</span>
          </span>
        </a>

        {/* Desktop Navigation Links */}
        <nav aria-label="Primary navigation">
          <ul className="nav-links">
            <li><a href="#features" className="nav-link">Features</a></li>
            <li><a href="#how-it-works" className="nav-link">How It Works</a></li>
            <li><a href="#languages" className="nav-link">Languages</a></li>
          </ul>
        </nav>

        {/* Action Controls */}
        <div className="nav-actions">
          {/* Service Status Badge */}
          {geminiStatus && (
            <div
              className="api-pill navbar-status-pill"
              title={geminiStatus.connected ? 'AI subtitle service is active' : 'AI subtitle service is temporarily unavailable'}
            >
              <div className={`api-pill-dot ${geminiStatus.connected ? '' : 'error'}`} />
              <span>
                {geminiStatus.connected ? 'AI Service Active' : 'Service Offline'}
              </span>
            </div>
          )}

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            className="theme-toggle-btn"
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          {/* Desktop CTA */}
          <button type="button" onClick={onGetStartedClick} className="btn btn-primary btn-sm navbar-cta-desktop">
            <Sparkles size={15} />
            <span>Generate Now</span>
          </button>

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            className="mobile-menu-toggle"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-menu"
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {/* Collapsible Mobile Navigation Menu */}
      {mobileMenuOpen && (
        <nav id="mobile-nav-menu" className="mobile-nav-menu" aria-label="Mobile navigation">
          <div className="container mobile-nav-inner">
            <a href="#features" className="mobile-nav-link" onClick={handleNavAction}>
              Features
            </a>
            <a href="#how-it-works" className="mobile-nav-link" onClick={handleNavAction}>
              How It Works
            </a>
            <a href="#languages" className="mobile-nav-link" onClick={handleNavAction}>
              Languages
            </a>
            {geminiStatus && (
              <div className="mobile-nav-status">
                <div
                  className="api-pill"
                  title={geminiStatus.connected ? 'AI subtitle service is active' : 'AI subtitle service is temporarily unavailable'}
                >
                  <div className={`api-pill-dot ${geminiStatus.connected ? '' : 'error'}`} />
                  <span>
                    {geminiStatus.connected ? 'AI Service Active' : 'Service Offline'}
                  </span>
                </div>
              </div>
            )}
            <button type="button" onClick={handleCtaClick} className="btn btn-primary mobile-nav-cta">
              <Sparkles size={16} />
              <span>Generate Now</span>
            </button>
          </div>
        </nav>
      )}
    </header>
  );
};
