// ESLint flat config — règles de sécurité (S-03, S-07)
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import security from "eslint-plugin-security";
import nounsanitized from "eslint-plugin-no-unsanitized";

export default tseslint.config(
  {
    ignores: [
      "dist/",
      "coverage/",
      "playwright-report/",
      "test-results/",
      ".lighthouseci/",
      "design/",
      "node_modules/",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  security.configs.recommended,
  nounsanitized.configs.recommended, // interdit innerHTML / outerHTML / insertAdjacentHTML / document.write
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-script-url": "error",
      // Forcer crypto.getRandomValues pour le shuffle (S-07)
      "no-restricted-properties": [
        "error",
        {
          object: "Math",
          property: "random",
          message: "Utiliser randomInt() (crypto.getRandomValues) — voir src/core/shuffle.ts",
        },
      ],
      // Défense en profondeur : aucune construction de HTML sérialisé, même hors innerHTML.
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='createContextualFragment']",
          message: "Interdit : construire le DOM avec src/ui/dom.ts (textContent).",
        },
        {
          selector: "NewExpression[callee.name='DOMParser']",
          message: "Interdit : construire le DOM avec src/ui/dom.ts (textContent).",
        },
      ],
      // Faux positifs systématiques sur l'indexation de tableaux typés par TypeScript
      // (arr[i], record[key]) : TypeScript strict + noUncheckedIndexedAccess couvrent le risque.
      // Décision documentée dans docs/04-rapport-securite.md.
      "security/detect-object-injection": "off",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: false }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["tests/**/*.ts"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-empty-function": "off",
      "@typescript-eslint/no-extraneous-class": "off",
      // Les tests vérifient justement le rejet d'URL javascript: (S-05).
      "no-script-url": "off",
    },
  },
  {
    // Outillage local (scripts, tests) : chemins construits à partir de constantes du dépôt,
    // jamais d'une entrée utilisateur.
    files: ["scripts/**", "tests/**"],
    rules: { "security/detect-non-literal-fs-filename": "off" },
  },
  {
    files: ["**/*.js", "**/*.mjs"],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      globals: { console: "readonly", process: "readonly", Buffer: "readonly", URL: "readonly" },
    },
  },
);
