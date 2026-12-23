import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["dist/", "web-ext-artifacts/", "test/out/"] },
  js.configs.recommended,
  {
    files: ["src/**/*.js"],
    languageOptions: { globals: { ...globals.browser, browser: "readonly" } },
  },
  {
    files: ["scripts/**", "test/**", "*.js"],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser, browser: "readonly", Services: "readonly" },
    },
  },
  {
    rules: {
      "no-unused-vars": ["error", { caughtErrors: "none" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
];
