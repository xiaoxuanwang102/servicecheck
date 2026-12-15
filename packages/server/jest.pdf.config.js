const base = require('./jest.config');

module.exports = {
  ...base,
  testMatch: ['**/knowledge-file-pdf.integration.spec.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
  collectCoverageFrom: [],
};
