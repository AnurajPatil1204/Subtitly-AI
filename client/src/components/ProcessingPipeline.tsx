import React from 'react';
import { CheckCircle2, Loader2, AlertCircle, Cpu, MinusCircle } from 'lucide-react';
import { PipelineStage } from '../types';

interface ProcessingPipelineProps {
  stages: PipelineStage[];
  currentStageId: string | null;
  errorMessage?: string | null;
}

export const ProcessingPipeline: React.FC<ProcessingPipelineProps> = ({
  stages,
  currentStageId,
  errorMessage
}) => {
  return (
    <div className="pipeline-container">
      <div className="pipeline-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <div style={{ width: 28, height: 28, borderRadius: '6px', background: 'rgba(139, 92, 246, 0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#a78bfa' }}>
            <Cpu size={16} />
          </div>
          <h4 style={{ fontSize: '1rem', fontWeight: 700 }}>AI Processing Pipeline</h4>
        </div>
        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
          Powered by AI & Video Processing
        </span>
      </div>

      {/* 7 Pipeline Stages Grid */}
      <div className="pipeline-steps-grid">
        {stages.map((stage, idx) => {
          const isActive = stage.status === 'running';
          const isCompleted = stage.status === 'completed';
          const isError = stage.status === 'error';
          const isSkipped = stage.status === 'skipped';

          return (
            <div
              key={stage.id}
              className={`pipeline-step-card ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''} ${isError ? 'error' : ''} ${isSkipped ? 'skipped' : ''}`}
            >
              <div className="step-indicator">
                {isCompleted ? (
                  <CheckCircle2 size={16} />
                ) : isActive ? (
                  <Loader2 size={16} className="spinner" />
                ) : isError ? (
                  <AlertCircle size={16} />
                ) : isSkipped ? (
                  <MinusCircle size={16} />
                ) : (
                  <span>{idx + 1}</span>
                )}
              </div>
              <div className="step-title">{stage.label}</div>
              <div className="step-status">
                {isCompleted
                  ? 'Completed'
                  : isActive
                  ? 'In Progress...'
                  : isError
                  ? 'Failed'
                  : isSkipped
                  ? 'Skipped'
                  : 'Pending'}
              </div>
            </div>
          );
        })}
      </div>

      {/* Error message card if any stage failed */}
      {errorMessage && (
        <div className="pipeline-error-banner">
          <AlertCircle size={18} style={{ color: '#f43f5e', flexShrink: 0, marginTop: '2px' }} />
          <span><strong>Processing Failed:</strong> {errorMessage}</span>
        </div>
      )}
    </div>
  );
};
