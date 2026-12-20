import React from 'react';
import { Sliders, Type, Palette, AlignVerticalSpaceAround, Eye } from 'lucide-react';
import { SubtitleStyle } from '../types';

interface SubtitleStylerProps {
  style: SubtitleStyle;
  onChangeStyle: (updated: Partial<SubtitleStyle>) => void;
}

export const SubtitleStyler: React.FC<SubtitleStylerProps> = ({
  style,
  onChangeStyle
}) => {
  return (
    <div className="styler-bar">
      {/* 1. Font Size */}
      <div className="styler-control">
        <label className="styler-label">
          <Type size={13} />
          <span>Font Size ({style.fontSize}px)</span>
        </label>
        <input
          type="range"
          min="14"
          max="36"
          step="1"
          value={style.fontSize}
          onChange={(e) => onChangeStyle({ fontSize: parseInt(e.target.value, 10) })}
          style={{ width: '100%', cursor: 'pointer' }}
        />
      </div>

      {/* 2. Text Color */}
      <div className="styler-control">
        <label className="styler-label">
          <Palette size={13} />
          <span>Text Color</span>
        </label>
        <div className="color-picker-wrap">
          <input
            type="color"
            className="color-input"
            value={style.fontColor}
            onChange={(e) => onChangeStyle({ fontColor: e.target.value })}
          />
          <span style={{ fontSize: '0.85rem', fontFamily: 'var(--font-mono)' }}>
            {style.fontColor.toUpperCase()}
          </span>
        </div>
      </div>

      {/* 3. Background Color */}
      <div className="styler-control">
        <label className="styler-label">
          <Palette size={13} />
          <span>Background</span>
        </label>
        <div className="color-picker-wrap">
          <input
            type="color"
            className="color-input"
            value={style.backgroundColor}
            onChange={(e) => onChangeStyle({ backgroundColor: e.target.value })}
          />
          <span style={{ fontSize: '0.85rem', fontFamily: 'var(--font-mono)' }}>
            {style.backgroundColor.toUpperCase()}
          </span>
        </div>
      </div>

      {/* 4. Background Opacity */}
      <div className="styler-control">
        <label className="styler-label">
          <Eye size={13} />
          <span>Box Opacity ({Math.round(style.backgroundOpacity * 100)}%)</span>
        </label>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={style.backgroundOpacity}
          onChange={(e) => onChangeStyle({ backgroundOpacity: parseFloat(e.target.value) })}
          style={{ width: '100%', cursor: 'pointer' }}
        />
      </div>

      {/* 5. Position: Bottom, Middle, Top */}
      <div className="styler-control styler-control-position">
        <label className="styler-label">
          <AlignVerticalSpaceAround size={13} />
          <span>Position</span>
        </label>
        <div className="mode-toggle-group">
          <button
            type="button"
            className={`mode-toggle-btn ${style.position === 'bottom' ? 'active' : ''}`}
            onClick={() => onChangeStyle({ position: 'bottom' })}
          >
            Bottom
          </button>
          <button
            type="button"
            className={`mode-toggle-btn ${style.position === 'middle' ? 'active' : ''}`}
            onClick={() => onChangeStyle({ position: 'middle' })}
          >
            Middle
          </button>
          <button
            type="button"
            className={`mode-toggle-btn ${style.position === 'top' ? 'active' : ''}`}
            onClick={() => onChangeStyle({ position: 'top' })}
          >
            Top
          </button>
        </div>
      </div>
    </div>
  );
};
