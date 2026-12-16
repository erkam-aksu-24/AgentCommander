// @ts-check
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "stt/**", "launcher/**", "public/**", "data/**", "scripts/fixtures/**", "**/*.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts", "scripts/**/*.ts", "test/**/*.ts", "vitest.config.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["web/src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
    },
  },
  {
    // web/src stays at warn while its cleanup is in progress; everything else is strict.
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "no-useless-escape": "warn",
      "no-irregular-whitespace": "warn",
      "no-control-regex": "warn",
      "prefer-const": "warn",
      "@typescript-eslint/no-unused-vars": "warn",
    },
  },
  {
    ignores: ["web/src/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "no-useless-escape": "error",
      "no-irregular-whitespace": "error",
      "no-control-regex": "error",
      "prefer-const": "error",
      "@typescript-eslint/no-unused-vars": "error",
    },
  },
  {
    files: ["web/src/**/*.{ts,tsx}"],
    rules: {
      "react-hooks/set-state-in-effect": "error",
      "react-hooks/refs": "error",
      "react-hooks/purity": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
);
