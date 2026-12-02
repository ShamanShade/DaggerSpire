// BASE_URL serves the web build from a sub-path, e.g. GitHub Pages at /DaggerSpire.
module.exports = ({ config }) => ({
  ...config,
  experiments: { ...config.experiments, ...(process.env.BASE_URL ? { baseUrl: process.env.BASE_URL } : {}) },
});
