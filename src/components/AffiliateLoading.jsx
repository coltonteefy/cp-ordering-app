import React from 'react';
import './AffiliateTool.css';

// Live loading indicator. Indeterminate while waiting; pass progress (0-1) to show a real amount.
export const LoadingBar = ({ label, progress = null }) => (
  <div className="at-loading" role="status" aria-live="polite">
    <div className="at-loading-track">
      {progress === null ? (
        <div className="at-loading-fill indeterminate" />
      ) : (
        <div className="at-loading-fill" style={{ width: `${Math.round(Math.min(Math.max(progress, 0), 1) * 100)}%` }} />
      )}
    </div>
    <span className="at-loading-label"><span className="at-spinner" aria-hidden="true" />{label}</span>
  </div>
);
