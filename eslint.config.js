import ts from "typescript-eslint";
export default [
  { ignores: ["**/dist*/**", "**/test-results/**", "**/node_modules/**"] },
  ...ts.configs.recommended,
  { rules: { "@typescript-eslint/no-non-null-assertion": "error" } },
];
