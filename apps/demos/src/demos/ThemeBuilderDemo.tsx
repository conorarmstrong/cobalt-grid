import React from 'react';
import { ThemeDesigner } from '@cobalt-grid/react/designer';

export const ThemeBuilderDemo: React.FC = () => (
  <div>
    <div className="demo-card">
      <div className="demo-header">
        <div>
          <h2>Theme designer</h2>
          <p>
            Pick a base theme, take colours, control shape, icons and density from others, and edit every token. The
            Export tab gives CSS, <code>createTheme</code> code and design tokens for Figma. The Grid tab toggles common
            options and copies the props.
          </p>
        </div>
      </div>
      {/* snippet:start */}
      <ThemeDesigner initial={{ base: 'obsidian' }} />
      {/* snippet:end */}
    </div>
  </div>
);
