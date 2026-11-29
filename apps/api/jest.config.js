/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  rootDir: ".",
  testMatch: ["<rootDir>/tests/**/*.test.ts"],
  // Written for MongoDB and left behind on purpose: one checks MongoDB query
  // plans, the other a one-off move of covers that only old Mongo events had.
  testPathIgnorePatterns: [
    "/node_modules/",
    "<rootDir>/tests/event-indexes.test.ts",
    "<rootDir>/tests/cover-migration.test.ts",
  ],
  globalSetup: "<rootDir>/tests/helpers/global.setup.ts",
  setupFiles: ["<rootDir>/tests/helpers/env.setup.ts"],
  setupFilesAfterEnv: ["<rootDir>/tests/helpers/jest.setup.ts"],
  maxWorkers: 1,
  testTimeout: 30000,
  clearMocks: true,
};
