// Bundles the component into cobalt_grid_dash/cobalt_grid_dash.min.js. React is left to Dash.
const path = require('path');
const packageInfo = require('./package-info.json');

const dashLibraryName = packageInfo.name;

module.exports = {
  devtool: 'source-map',
  entry: { main: './src/lib/index.js' },
  output: {
    path: path.resolve(__dirname, dashLibraryName),
    filename: `${dashLibraryName}.min.js`,
    library: dashLibraryName,
    libraryTarget: 'window',
  },
  externals: {
    react: 'React',
    'react-dom': 'ReactDOM',
    'plotly.js': 'Plotly',
    'prop-types': 'PropTypes',
  },
  module: {
    rules: [{ test: /\.jsx?$/, exclude: /node_modules/, use: { loader: 'babel-loader' } }],
  },
  // The element and the core are one file: no chunks to ship beside the bundle
  performance: { hints: false },
};
